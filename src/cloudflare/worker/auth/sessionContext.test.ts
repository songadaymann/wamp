import { describe, expect, it } from 'vitest';
import type { AuthSessionResponse } from '../../../auth/model';
import { NOW, fixture } from '../activity/testDatabase';
import { resolveChatModerationViewer } from '../chat/moderation';
import { getRoomClaimQuota } from '../rooms/store';
import { handleAuthRequest } from './routes';
import { createSession } from './store';

function insertUserProgress(
  f: ReturnType<typeof fixture>,
  userId: string,
  options: { hiddenTrustScore?: number; claimOverride?: number | null } = {},
) {
  f.sqlite.prepare(`
    INSERT INTO user_progress (
      user_id, total_pxp, total_bxp, total_cxp, player_level, builder_level, curator_level,
      hidden_trust_score, trust_tier_internal, builder_claim_limit_override, created_at, updated_at
    ) VALUES (?, 0, 0, 0, 1, 1, 1, ?, 'T0', ?, ?, ?)
  `).run(userId, options.hiddenTrustScore ?? 60, options.claimOverride ?? null, NOW, NOW);
}

async function fetchSessionCountingRoundTrips(f: ReturnType<typeof fixture>, token: string) {
  let roundTrips = 0;
  const originalPrepare = f.env.DB.prepare.bind(f.env.DB);
  const originalBatch = f.env.DB.batch.bind(f.env.DB);
  f.env.DB.prepare = ((sql: string) => {
    const stmt = originalPrepare(sql);
    const origFirst = stmt.first.bind(stmt);
    const origAll = stmt.all.bind(stmt);
    const origRun = typeof stmt.run === 'function' ? stmt.run.bind(stmt) : null;
    stmt.first = (async (...args: unknown[]) => { roundTrips += 1; return origFirst(...(args as [])); }) as typeof stmt.first;
    stmt.all = (async (...args: unknown[]) => { roundTrips += 1; return origAll(...(args as [])); }) as typeof stmt.all;
    if (origRun) {
      stmt.run = (async (...args: unknown[]) => { roundTrips += 1; return origRun(...(args as [])); }) as typeof stmt.run;
    }
    return stmt;
  }) as typeof f.env.DB.prepare;
  f.env.DB.batch = (async (statements: Parameters<typeof originalBatch>[0]) => {
    roundTrips += 1;
    return originalBatch(statements);
  }) as typeof f.env.DB.batch;

  try {
    const url = new URL('https://api.wamp.land/api/auth/session');
    const request = new Request(url, { headers: { Cookie: `ep_session=${token}` } });
    const response = await handleAuthRequest(request, url, f.env);
    const body = await response.json() as AuthSessionResponse;
    return { status: response.status, body, roundTrips };
  } finally {
    f.env.DB.prepare = originalPrepare;
    f.env.DB.batch = originalBatch;
  }
}

describe('GET /api/auth/session batched context (F344)', () => {
  it('resolves an existing signed-in user in at most 2 D1 round-trips matching legacy helpers', async () => {
    const f = fixture();
    // Age p1 past the 3-day new-account trust hold so trust score governs tier.
    f.sqlite.prepare(`UPDATE users SET created_at = '2025-01-01T00:00:00.000Z' WHERE id = 'p1'`).run();
    insertUserProgress(f, 'p1', { hiddenTrustScore: 85 });
    const token = await createSession(f.env, 'p1');

    const { status, body, roundTrips } = await fetchSessionCountingRoundTrips(f, token);
    expect(status).toBe(200);
    expect(roundTrips).toBeLessThanOrEqual(2);
    expect(body.authenticated).toBe(true);

    const expectedMod = await resolveChatModerationViewer(f.env, body.user);
    const expectedQuota = await getRoomClaimQuota(f.env, 'p1', 'session');
    expect(body.chatModeration).toEqual(expectedMod);
    expect(body.roomDailyClaimLimit).toBe(expectedQuota.limit);
    expect(body.roomClaimsUsedToday).toBe(expectedQuota.claimsUsedToday);
    expect(body.roomClaimsRemainingToday).toBe(expectedQuota.claimsRemainingToday);
  });

  it('preserves admin, owner, banned, 0-override, and brand-new user backfill parity', async () => {
    const f = fixture();
    f.sqlite.prepare(`UPDATE users SET created_at = '2025-01-01T00:00:00.000Z' WHERE id IN ('p1', 'p2')`).run();

    // 1. Admin + 0 claim override (must stay 0, never fall back to tier default)
    insertUserProgress(f, 'p1', { hiddenTrustScore: 95, claimOverride: 0 });
    f.sqlite.prepare(`INSERT INTO chat_admins (user_id, granted_by_user_id, created_at) VALUES ('p1', 'p2', ?)`).run(NOW);
    const adminToken = await createSession(f.env, 'p1');
    const adminRes = await fetchSessionCountingRoundTrips(f, adminToken);
    expect(adminRes.roundTrips).toBeLessThanOrEqual(2);
    expect(adminRes.body.chatModeration).toEqual({ role: 'admin', banned: false });
    expect(adminRes.body.roomDailyClaimLimit).toBe(0);
    expect(adminRes.body.roomClaimsRemainingToday).toBe(0);

    // 2. Owner email overrides admin and ignores chat_bans
    f.env.CHAT_OWNER_EMAILS = 'p1@example.test';
    f.sqlite.prepare(`INSERT INTO chat_bans (user_id, banned_by_user_id, created_at) VALUES ('p1', 'p2', ?)`).run(NOW);
    const ownerRes = await fetchSessionCountingRoundTrips(f, adminToken);
    expect(ownerRes.body.chatModeration).toEqual({ role: 'owner', banned: false });
    f.env.CHAT_OWNER_EMAILS = undefined;

    // 3. Brand-new user without user_progress row falls back to backfill cleanly + reflects chat ban
    f.sqlite.prepare(`INSERT INTO chat_bans (user_id, banned_by_user_id, created_at) VALUES ('p2', 'p1', ?)`).run(NOW);
    const newUserToken = await createSession(f.env, 'p2');
    const bannedRes = await fetchSessionCountingRoundTrips(f, newUserToken);
    expect(bannedRes.status).toBe(200);
    expect(bannedRes.body.chatModeration).toEqual({ role: 'none', banned: true });
    expect(bannedRes.body.roomDailyClaimLimit).toBe(5); // T0 due to active chat ban
  });
});
