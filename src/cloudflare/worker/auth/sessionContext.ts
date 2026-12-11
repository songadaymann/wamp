import type { AuthUser } from '../../../auth/model';
import type { ChatModerationRole, ChatModerationViewer } from '../../../chat/model';
import { isChatOwnerEmail } from '../chat/moderation';
import type { D1PreparedStatement, Env, UserProgressRow } from '../core/types';
import { buildBuilderCapabilitySummary } from '../progression/capabilities';
import {
  loadOrBackfillUserProgress,
  normalizeUserProgressRow,
  USER_PROGRESS_SELECT_SQL,
} from '../progression/progressRows';
import { computeEffectiveTrustState } from '../progression/trustCaps';

export interface SessionViewerContext {
  chatModeration: ChatModerationViewer;
  roomDailyClaimLimit: number;
  roomClaimsUsedToday: number;
  roomClaimsRemainingToday: number;
}

function getUtcDayStartIso(isoTimestamp: string): string {
  const date = new Date(isoTimestamp);
  date.setUTCHours(0, 0, 0, 0);
  return date.toISOString();
}

/**
 * Loads chat moderation role/ban status and daily room claim quota in one D1 batch
 * round-trip (F344), falling back to progress backfill only for brand-new accounts
 * that have no `user_progress` row yet.
 */
export async function loadSessionViewerContext(
  env: Env,
  user: AuthUser,
  nowIso: string = new Date().toISOString(),
): Promise<SessionViewerContext> {
  const utcDayStart = getUtcDayStartIso(nowIso);
  const hasUserCreatedAt = Boolean(user.createdAt?.trim());

  const statements: D1PreparedStatement[] = [
    env.DB.prepare('SELECT user_id FROM chat_admins WHERE user_id = ? LIMIT 1').bind(user.id),
    env.DB.prepare('SELECT created_at FROM chat_bans WHERE user_id = ? LIMIT 1').bind(user.id),
    env.DB.prepare(USER_PROGRESS_SELECT_SQL).bind(user.id),
    env.DB.prepare(
      `
        SELECT created_at
        FROM admin_suspicious_invalidation_audit
        WHERE target_user_id = ?
        ORDER BY created_at DESC
        LIMIT 1
      `,
    ).bind(user.id),
    env.DB.prepare(
      `
        SELECT created_at
        FROM chat_ban_audit
        WHERE user_id = ?
        ORDER BY created_at DESC
        LIMIT 1
      `,
    ).bind(user.id),
    env.DB.prepare(
      `
        SELECT COUNT(*) AS claim_count
        FROM rooms
        WHERE claimer_user_id = ?
          AND claimed_at IS NOT NULL
          AND claimed_at >= ?
          AND (
            published_json IS NULL
            OR json_extract(published_json, '$.publishedAt') IS NULL
            OR json_extract(published_json, '$.publishedAt') >= claimed_at
          )
      `,
    ).bind(user.id, utcDayStart),
  ];
  if (!hasUserCreatedAt) {
    statements.push(env.DB.prepare('SELECT created_at FROM users WHERE id = ? LIMIT 1').bind(user.id));
  }

  const results = await env.DB.batch<{ results?: Record<string, unknown>[] }>(statements);
  const chatAdminRow = results[0]?.results?.[0] as { user_id?: string } | undefined;
  const activeChatBanRow = (results[1]?.results?.[0] as { created_at: string | null } | undefined) ?? null;
  const rawProgressRow = (results[2]?.results?.[0] as UserProgressRow | undefined) ?? null;
  const suspiciousRow = (results[3]?.results?.[0] as { created_at: string | null } | undefined) ?? null;
  const chatBanAuditRow = (results[4]?.results?.[0] as { created_at: string | null } | undefined) ?? null;
  const claimCountRow = (results[5]?.results?.[0] as { claim_count: number | string | null } | undefined) ?? null;
  const userRow = !hasUserCreatedAt
    ? ((results[6]?.results?.[0] as { created_at: string | null } | undefined) ?? null)
    : null;

  const role: ChatModerationRole = isChatOwnerEmail(env, user.email)
    ? 'owner'
    : chatAdminRow
      ? 'admin'
      : 'none';
  const chatModeration: ChatModerationViewer = {
    role,
    banned: role === 'none' ? activeChatBanRow !== null : false,
  };

  const progress = normalizeUserProgressRow(rawProgressRow)
    ?? await loadOrBackfillUserProgress(env, user.id);
  const trustState = computeEffectiveTrustState({
    rawScore: progress.hidden_trust_score,
    suspiciousAuditCreatedAt: suspiciousRow?.created_at ?? null,
    chatBanAuditCreatedAt: chatBanAuditRow?.created_at ?? null,
    activeChatBanPresent: activeChatBanRow !== null,
    activeChatBanCreatedAt: activeChatBanRow?.created_at ?? null,
    accountCreatedAt: hasUserCreatedAt ? user.createdAt : (userRow?.created_at ?? null),
    nowMs: Date.parse(nowIso),
  });
  const capabilities = buildBuilderCapabilitySummary(env, progress, 'session', trustState.effectiveTier);
  const roomDailyClaimLimit = capabilities.claimLimitPerDay;
  const roomClaimsUsedToday = Number(claimCountRow?.claim_count ?? 0);

  return {
    chatModeration,
    roomDailyClaimLimit,
    roomClaimsUsedToday,
    roomClaimsRemainingToday: Math.max(0, roomDailyClaimLimit - roomClaimsUsedToday),
  };
}
