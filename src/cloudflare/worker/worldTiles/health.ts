import { deliverEmail, EmailDeliveryHttpError } from '../email/delivery';
import { emailConfigured } from '../email/provider';
import { WORLD_TILE_AUTHORING_ASSET_CONTRACT_HASH } from '../../../worldTiles/assetContract';
import type { WorldTileConfig } from '../../../worldTiles/model';
import { DEFAULT_ADMIN_REVIEW_EMAIL } from '../admin/reviewNotifications';
import { DEFAULT_AUTH_EMAIL_FROM } from '../auth/store';
import type { D1DatabaseSession, Env } from '../core/types';

export const WORLD_MAP_HEALTH_CRON = '7,22,37,52 * * * *';
const REMINDER_MS = 24 * 60 * 60 * 1000;
const BASE_RETRY_BACKOFF_MS = 5 * 60 * 1000;
const MAX_RETRY_BACKOFF_MS = 4 * 60 * 60 * 1000;
const MAX_ALERT_ATTEMPTS = 12;
const HEALTH_URL = 'https://api.wamp.land/api/world/tiles/config';
const DOC_URL = 'https://github.com/songadaymann/wamp/blob/main/docs/overworld-tile-pyramid.md';
type AlertKind = 'outage' | 'reminder' | 'recovery' | 'test';
type Fetcher = typeof fetch;

interface Observation {
  status: 'healthy' | 'unhealthy';
  reason: string;
  config: WorldTileConfig | null;
}
interface HealthState {
  revision: number;
  status: Observation['status'];
  incident_id: string | null;
  last_alert_created_at: string | null;
  last_event_id: string | null;
}
interface Message { from: string; to: string; subject: string; text: string }
interface PendingAlert { id: string; message_json: string; attempts: number }

function isPermanentDeliveryHttpFailure(error: unknown): boolean {
  return error instanceof EmailDeliveryHttpError
    && error.status >= 400
    && error.status < 500
    && error.status !== 429;
}

function computeAlertRetryBackoffMs(attempts: number): number {
  return Math.min(MAX_RETRY_BACKOFF_MS, BASE_RETRY_BACKOFF_MS * 2 ** Math.max(0, attempts - 1));
}

export function worldMapAlertRecipient(env: Env): string {
  return env.WORLD_MAP_ALERT_EMAIL?.trim() || env.ADMIN_REVIEW_EMAIL?.trim() || DEFAULT_ADMIN_REVIEW_EMAIL;
}
export function worldMapAlertsConfigured(env: Env): boolean {
  return env.WORLD_MAP_HEALTH_ALERTS_ENABLED === '1' && emailConfigured(env)
    && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(worldMapAlertRecipient(env));
}

export async function observeWorldMap(fetcher: Fetcher = fetch): Promise<Observation> {
  try {
    const response = await fetcher(`${HEALTH_URL}?healthCheck=${Date.now()}`, {
      headers: { 'Cache-Control': 'no-cache' }, signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) throw new Error(`Public map config returned HTTP ${response.status}.`);
    const config = await response.json() as WorldTileConfig;
    const healthy = config.schemaVersion === 1 && config.available === true
      && typeof config.activeRendererVersion === 'string' && config.activeRendererVersion.length > 0
      && config.rolloutPercentage > 0
      && config.activeRendererAssetContractHash === WORLD_TILE_AUTHORING_ASSET_CONTRACT_HASH
      && config.expectedRendererAssetContractHash === WORLD_TILE_AUTHORING_ASSET_CONTRACT_HASH;
    return { status: healthy ? 'healthy' : 'unhealthy', config,
      reason: healthy ? 'Compatible imagery is available.' : 'Fast-map imagery is disabled or its asset fingerprint is incompatible.' };
  } catch (error) {
    return { status: 'unhealthy', config: null,
      reason: error instanceof Error ? error.message.slice(0, 300) : 'Public map config could not be checked.' };
  }
}

function buildMessage(env: Env, kind: AlertKind, observation: Observation, createdAt: string): Message {
  const subject = {
    outage: '[WAMP] Fast world map is unavailable',
    reminder: '[WAMP] Fast world map is still unavailable',
    recovery: '[WAMP] Fast world map is back',
    test: '[WAMP] Fast-map alerts are enabled',
  }[kind];
  const intro = kind === 'test' ? 'This confirms your direct fast-map email alerts are enabled.'
    : observation.status === 'healthy' ? 'The fast world map is available again.'
      : 'The fast world map check failed. WAMP may be using the slower preview fallback.';
  return {
    from: env.AUTH_EMAIL_FROM?.trim() || DEFAULT_AUTH_EMAIL_FROM,
    to: worldMapAlertRecipient(env), subject,
    text: [intro, '', `Status: ${observation.status}`, `Reason: ${observation.reason}`, `Checked: ${createdAt}`,
      `Active renderer: ${observation.config?.activeRendererVersion ?? 'unknown'}`,
      `Active asset fingerprint: ${observation.config?.activeRendererAssetContractHash ?? 'unknown'}`,
      `Required asset fingerprint: ${WORLD_TILE_AUTHORING_ASSET_CONTRACT_HASH}`, '',
      ...(observation.status === 'unhealthy' ? ['For a catalog mismatch: rebuild and verify imagery for the current assets, then activate the matching renderer.', ''] : []),
      'Checks run every 15 minutes. Outages get one initial email, daily reminders, and a recovery email.',
      `Map: https://wamp.land`, `Recovery instructions: ${DOC_URL}`,
    ].join('\n'),
  };
}

async function recordObservation(db: D1DatabaseSession, env: Env, observation: Observation, now: string): Promise<void> {
  await db.batch([db.prepare(`INSERT OR IGNORE INTO world_map_health_state
    (id, revision, status, last_checked_at, snapshot_json) VALUES (1, 0, 'healthy', ?, '{}')`).bind(now)]);
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const state = await db.prepare('SELECT * FROM world_map_health_state WHERE id = 1').first<HealthState>();
    if (!state) throw new Error('World map health state is missing.');
    let kind: AlertKind | null = null;
    let incidentId = state.incident_id;
    if (observation.status !== state.status) {
      kind = observation.status === 'unhealthy' ? 'outage' : 'recovery';
      if (kind === 'outage') incidentId = crypto.randomUUID();
    } else if (observation.status === 'unhealthy' && (!state.last_alert_created_at
      || Date.parse(now) - Date.parse(state.last_alert_created_at) >= REMINDER_MS)) kind = 'reminder';
    const checkId = crypto.randomUUID();
    const eventId = kind ? crypto.randomUUID() : state.last_event_id;
    const statements = [db.prepare(`UPDATE world_map_health_state SET revision = revision + 1,
      status = ?, incident_id = ?, last_checked_at = ?, last_check_id = ?, snapshot_json = ?, last_event_id = ?, last_alert_created_at = ?
      WHERE id = 1 AND revision = ?`).bind(observation.status, incidentId, now, checkId, JSON.stringify(observation), eventId,
        kind && kind !== 'recovery' ? now : state.last_alert_created_at, state.revision)];
    if (kind) statements.push(db.prepare(`INSERT OR IGNORE INTO world_map_health_alerts
      (id, kind, incident_id, message_json, created_at)
      SELECT ?, ?, ?, ?, ? FROM world_map_health_state WHERE id = 1 AND last_event_id = ?`).bind(eventId, kind,
        incidentId, JSON.stringify(buildMessage(env, kind, observation, now)), now, eventId));
    await db.batch(statements);
    const updated = await db.prepare('SELECT last_check_id FROM world_map_health_state WHERE id = 1')
      .first<{ last_check_id: string }>();
    if (updated?.last_check_id === checkId) return;
  }
  throw new Error('Concurrent world map checks changed the health state; retry on the next check.');
}

async function sendPendingAlerts(db: D1DatabaseSession, env: Env, now: string, fetcher: Fetcher): Promise<number> {
  let sent = 0;
  let deadLetterError: string | null = null;
  for (let index = 0; index < 5; index += 1) {
    const token = crypto.randomUUID();
    const leaseUntil = new Date(Date.parse(now) + 120_000).toISOString();
    const alert = await db.prepare(`UPDATE world_map_health_alerts SET lease_token = ?, lease_until = ?, attempts = attempts + 1
      WHERE id = (SELECT id FROM world_map_health_alerts WHERE sent_at IS NULL AND failed_at IS NULL AND (lease_until IS NULL OR lease_until <= ?)
        ORDER BY created_at, rowid LIMIT 1) RETURNING id, message_json, attempts`).bind(token, leaseUntil, now).first<PendingAlert>();
    if (!alert) break;
    try {
      const id = await deliverEmail(env, JSON.parse(alert.message_json), `wamp-world-map/${alert.id}`, fetcher);
      await db.batch([db.prepare(`UPDATE world_map_health_alerts SET sent_at = ?, provider_id = ?,
        lease_token = NULL, lease_until = NULL, last_error = NULL WHERE id = ? AND lease_token = ?`).bind(now, id, alert.id, token)]);
      sent += 1;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Fast-map email delivery failed.';
      const attemptCount = Number(alert.attempts ?? 1);
      if (isPermanentDeliveryHttpFailure(error) || error instanceof SyntaxError || attemptCount >= MAX_ALERT_ATTEMPTS) {
        // Dead-letter permanent 4xx, malformed payloads, or exhausted rows so they cannot block newer incidents (F335).
        await db.batch([db.prepare(`UPDATE world_map_health_alerts SET failed_at = ?, lease_token = NULL, lease_until = NULL,
          last_error = ? WHERE id = ? AND lease_token = ?`).bind(now, message.slice(0, 300), alert.id, token)]);
        deadLetterError ??= message;
        continue;
      }
      const retryUntil = new Date(Date.parse(now) + computeAlertRetryBackoffMs(attemptCount)).toISOString();
      await db.batch([db.prepare(`UPDATE world_map_health_alerts SET lease_token = NULL, lease_until = ?,
        last_error = ? WHERE id = ? AND lease_token = ?`).bind(retryUntil, message.slice(0, 300), alert.id, token)]);
      throw new Error(message);
    }
  }
  const cutoff = new Date(Date.parse(now) - 30 * 24 * 60 * 60 * 1000).toISOString();
  await db.batch([db.prepare('DELETE FROM world_map_health_alerts WHERE sent_at < ? OR failed_at < ?')
    .bind(cutoff, cutoff)]);
  if (deadLetterError) throw new Error(deadLetterError);
  return sent;
}

export async function checkAndAlertWorldMap(env: Env, options: { testId?: string; now?: string; fetcher?: Fetcher } = {}) {
  if (env.WORLD_MAP_HEALTH_ALERTS_ENABLED !== '1') return { enabled: false, status: 'disabled', sent: 0 };
  if (!worldMapAlertsConfigured(env)) throw new Error('Fast-map alerts require a valid recipient and email delivery.');
  const now = options.now ?? new Date().toISOString();
  const fetcher = options.fetcher ?? fetch;
  const observation = await observeWorldMap(fetcher);
  const db = env.DB.withSession?.('first-primary') ?? env.DB;
  await recordObservation(db, env, observation, now);
  if (options.testId) {
    if (!/^[a-zA-Z0-9_-]{8,128}$/.test(options.testId)) throw new Error('A stable 8-128 character test id is required.');
    await db.batch([db.prepare(`INSERT OR IGNORE INTO world_map_health_alerts
      (id, kind, message_json, created_at) VALUES (?, 'test', ?, ?)`).bind(`test-${options.testId}`,
        JSON.stringify(buildMessage(env, 'test', observation, now)), now)]);
  }
  const sent = await sendPendingAlerts(db, env, now, fetcher);
  return { enabled: true, status: observation.status, sent };
}

export async function loadWorldMapHealthStatus(env: Env) {
  const state = await env.DB.prepare('SELECT status, last_checked_at FROM world_map_health_state WHERE id = 1').first();
  const pending = await env.DB.prepare('SELECT COUNT(*) AS count FROM world_map_health_alerts WHERE sent_at IS NULL AND failed_at IS NULL').first<{ count: number }>();
  return { enabled: env.WORLD_MAP_HEALTH_ALERTS_ENABLED === '1', emailConfigured: worldMapAlertsConfigured(env),
    recipient: worldMapAlertRecipient(env), state, pendingAlerts: pending?.count ?? 0 };
}
