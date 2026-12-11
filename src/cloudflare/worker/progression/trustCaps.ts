import { getObjectById, type PlacedObject } from '../../../config';
import type { RoomSnapshot } from '../../../persistence/roomModel';
import type { BuilderCapabilitySummary, TrustTier } from '../../../progression/model';
import { HttpError } from '../core/http';
import type { Env, UserProgressRow } from '../core/types';
import { buildBuilderCapabilitySummary as buildCapabilitySummary } from './capabilities';
import { loadOrBackfillUserProgress } from './progressRows';
import {
  getUtcDayKey,
  parseRowNumber,
  TRUST_PENALTY_WINDOW_MS,
  trustTierFromScore,
} from './shared';

export interface RoomCapabilitySnapshot {
  trustTier: TrustTier;
  claimLimitPerDay: number;
  publishLimitPerDay: number;
  expandedRoomCellLimit: number;
  objectLimit: number;
  collectibleLimit: number;
}

export interface EffectiveTrustState {
  rawScore: number;
  rawTier: TrustTier;
  effectiveScore: number;
  effectiveTier: TrustTier;
  penaltyActive: boolean;
  suspiciousPenaltyActive: boolean;
  chatPenaltyActive: boolean;
  /** Accounts younger than NEW_ACCOUNT_TRUST_HOLD_MS stay T0 whatever their score. */
  newAccountHold: boolean;
}

export const NEW_ACCOUNT_TRUST_HOLD_MS = 3 * 24 * 60 * 60 * 1000;
const NEW_ACCOUNT_MAX_TRUST_SCORE = 39;

function isPenaltyWindowActive(timestamp: string | null, nowMs: number): boolean {
  if (!timestamp) {
    return false;
  }
  const parsedMs = Date.parse(timestamp);
  return Number.isFinite(parsedMs) && parsedMs + TRUST_PENALTY_WINDOW_MS > nowMs;
}

function pickLatestTimestamp(left: string | null, right: string | null): string | null {
  if (!left) {
    return right;
  }
  if (!right) {
    return left;
  }
  return Date.parse(left) >= Date.parse(right) ? left : right;
}

export interface EffectiveTrustStateInputs {
  rawScore: number;
  suspiciousAuditCreatedAt: string | null;
  chatBanAuditCreatedAt: string | null;
  activeChatBanPresent: boolean;
  activeChatBanCreatedAt: string | null;
  accountCreatedAt: string | null;
  nowMs?: number;
}

export function computeEffectiveTrustState(input: EffectiveTrustStateInputs): EffectiveTrustState {
  const nowMs = input.nowMs ?? Date.now();
  const latestChatBanAt = pickLatestTimestamp(
    input.chatBanAuditCreatedAt,
    input.activeChatBanCreatedAt,
  );
  const suspiciousPenaltyActive = isPenaltyWindowActive(input.suspiciousAuditCreatedAt, nowMs);
  const chatPenaltyActive =
    input.activeChatBanPresent || isPenaltyWindowActive(latestChatBanAt, nowMs);
  const penaltyActive = suspiciousPenaltyActive || chatPenaltyActive;
  const rawScore = input.rawScore;
  const accountCreatedMs = Date.parse(input.accountCreatedAt ?? '');
  const newAccountHold = Number.isFinite(accountCreatedMs) && nowMs - accountCreatedMs < NEW_ACCOUNT_TRUST_HOLD_MS;
  const effectiveScore = penaltyActive
    ? 0
    : newAccountHold ? Math.min(rawScore, NEW_ACCOUNT_MAX_TRUST_SCORE) : rawScore;

  return {
    rawScore,
    rawTier: trustTierFromScore(rawScore),
    effectiveScore,
    effectiveTier: trustTierFromScore(effectiveScore),
    penaltyActive,
    suspiciousPenaltyActive,
    chatPenaltyActive,
    newAccountHold,
  };
}

export async function loadEffectiveTrustState(
  env: Env,
  userId: string,
  progress?: UserProgressRow,
): Promise<EffectiveTrustState> {
  // None of the penalty reads needs the progress row, so all five share one wait (F333).
  const [resolvedProgress, suspiciousRow, chatBanAuditRow, activeChatBanRow, userRow] = await Promise.all([
    progress ?? loadOrBackfillUserProgress(env, userId),
    env.DB.prepare(
      `
        SELECT created_at
        FROM admin_suspicious_invalidation_audit
        WHERE target_user_id = ?
        ORDER BY created_at DESC
        LIMIT 1
      `
    )
      .bind(userId)
      .first<{ created_at: string | null }>(),
    env.DB.prepare(
      `
        SELECT created_at
        FROM chat_ban_audit
        WHERE user_id = ?
        ORDER BY created_at DESC
        LIMIT 1
      `
    )
      .bind(userId)
      .first<{ created_at: string | null }>(),
    env.DB.prepare(
      `
        SELECT created_at
        FROM chat_bans
        WHERE user_id = ?
        LIMIT 1
      `
    )
      .bind(userId)
      .first<{ created_at: string | null }>(),
    env.DB.prepare('SELECT created_at FROM users WHERE id = ? LIMIT 1')
      .bind(userId)
      .first<{ created_at: string | null }>(),
  ]);

  return computeEffectiveTrustState({
    rawScore: resolvedProgress.hidden_trust_score,
    suspiciousAuditCreatedAt: suspiciousRow?.created_at ?? null,
    chatBanAuditCreatedAt: chatBanAuditRow?.created_at ?? null,
    activeChatBanPresent: activeChatBanRow !== null,
    activeChatBanCreatedAt: activeChatBanRow?.created_at ?? null,
    accountCreatedAt: userRow?.created_at ?? null,
  });
}

export async function loadEffectiveTrustTier(
  env: Env,
  userId: string,
  progress?: UserProgressRow,
): Promise<TrustTier> {
  return (await loadEffectiveTrustState(env, userId, progress)).effectiveTier;
}

export async function loadBuilderCapabilitySummary(
  env: Env,
  progress: UserProgressRow,
  requestAuthSource: 'session' | 'api_token' | 'agent_token' | null,
): Promise<BuilderCapabilitySummary> {
  return buildCapabilitySummary(
    env,
    progress,
    requestAuthSource,
    await loadEffectiveTrustTier(env, progress.user_id, progress),
  );
}

function countCollectibleObjects(placedObjects: PlacedObject[]): number {
  let total = 0;
  for (const object of placedObjects) {
    const config = getObjectById(object.id);
    if (config?.category === 'collectible') {
      total += 1;
    }
  }

  return total;
}

export async function resolveRoomCapabilities(
  env: Env,
  userId: string,
  requestAuthSource: 'session' | 'api_token' | 'agent_token' | null,
): Promise<RoomCapabilitySnapshot> {
  const progress = await loadOrBackfillUserProgress(env, userId);
  const summary = await loadBuilderCapabilitySummary(env, progress, requestAuthSource);
  return {
    trustTier: summary.trustTier,
    claimLimitPerDay: summary.claimLimitPerDay,
    publishLimitPerDay: summary.publishLimitPerDay,
    expandedRoomCellLimit: summary.expandedRoomCellLimit,
    objectLimit: summary.objectLimit,
    collectibleLimit: summary.collectibleLimit,
  };
}

async function countDailyRoomPublishes(env: Env, userId: string, dayStartIso: string): Promise<number> {
  const roomRow = await env.DB.prepare(
    `
      SELECT COUNT(*) AS count
      FROM room_versions
      WHERE published_by_user_id = ?
        AND created_at >= ?
        AND NOT EXISTS (
          SELECT 1
          FROM room_versions AS prior_versions
          WHERE prior_versions.room_id = room_versions.room_id
            AND prior_versions.version < room_versions.version
        )
    `
  )
    .bind(userId, dayStartIso)
    .first<{ count: number | string | null }>();

  return parseRowNumber(roomRow?.count);
}

export async function assertUserCanPublishContent(
  env: Env,
  userId: string,
  requestAuthSource: 'session' | 'api_token' | 'agent_token' | null,
  nowIso: string = new Date().toISOString(),
): Promise<void> {
  const capabilities = await resolveRoomCapabilities(env, userId, requestAuthSource);
  const utcDayStart = `${getUtcDayKey(nowIso)}T00:00:00.000Z`;
  const publishCount = await countDailyRoomPublishes(env, userId, utcDayStart);
  if (publishCount >= capabilities.publishLimitPerDay) {
    throw new HttpError(
      429,
      `Daily publish limit reached. You can publish ${capabilities.publishLimitPerDay} new rooms per UTC day. Publishing an Expanded Room setup does not count toward this limit.`,
    );
  }
}

export function validateRoomObjectsAgainstCapabilities(
  room: RoomSnapshot,
  capabilities: RoomCapabilitySnapshot,
  previousRoom: RoomSnapshot | null,
): void {
  const previousPlacedObjectsCount = previousRoom?.placedObjects.length ?? 0;
  if (
    room.placedObjects.length > capabilities.objectLimit &&
    room.placedObjects.length > previousPlacedObjectsCount
  ) {
    throw new HttpError(
      429,
      `Builder cap reached. Your current trust tier allows ${capabilities.objectLimit} placed objects per room.`,
    );
  }

  const collectibleCount = countCollectibleObjects(room.placedObjects);
  const previousCollectibleCount = previousRoom ? countCollectibleObjects(previousRoom.placedObjects) : 0;
  if (
    collectibleCount > capabilities.collectibleLimit &&
    collectibleCount > previousCollectibleCount
  ) {
    throw new HttpError(
      429,
      `Builder cap reached. Your current trust tier allows ${capabilities.collectibleLimit} collectibles per room.`,
    );
  }
}
