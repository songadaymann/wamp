import { expect, it, vi } from 'vitest';
import type { Env } from '../core/types';
import { pruneExpiredRecords } from './pruneExpired';
import { purgeGuestReplays } from '../guestReplay/frames';
import { purgeBugReports } from '../bugReports/routes';
import { purgeLostSongSessions } from '../lostSongs/routes';
import { pruneGuestRuns } from '../guestRuns/attempts';
import { pruneRateLimitEvents } from '../core/rateLimit';
import { pruneClosedContentReports } from '../reports/routes';
import { checkDatabaseSize } from './databaseSize';
import { runHourlyMaintenance } from './hourly';
vi.mock('./pruneExpired', () => ({ pruneExpiredRecords: vi.fn() }));
vi.mock('../guestReplay/frames', () => ({ purgeGuestReplays: vi.fn() }));
vi.mock('../bugReports/routes', () => ({ purgeBugReports: vi.fn() }));
vi.mock('../lostSongs/routes', () => ({ purgeLostSongSessions: vi.fn() }));
vi.mock('../guestRuns/attempts', () => ({ pruneGuestRuns: vi.fn() }));
vi.mock('../core/rateLimit', () => ({ pruneRateLimitEvents: vi.fn() }));
vi.mock('../reports/routes', () => ({ pruneClosedContentReports: vi.fn() }));
vi.mock('./databaseSize', () => ({ checkDatabaseSize: vi.fn() }));
it('passes the scheduled timestamp to expiry cleanup and preserves existing maintenance', async () => {
  vi.clearAllMocks();
  const env = {} as Env;
  const now = new Date('2026-10-14T01:17:00.000Z');
  await runHourlyMaintenance(env, now);
  expect(pruneExpiredRecords).toHaveBeenCalledExactlyOnceWith(env, now);
  expect(purgeGuestReplays).toHaveBeenCalledExactlyOnceWith(env, now.toISOString());
  expect(pruneClosedContentReports).toHaveBeenCalledExactlyOnceWith(env, now);
  expect(checkDatabaseSize).toHaveBeenCalledExactlyOnceWith(env, now);
  for (const cleanup of [purgeBugReports, purgeLostSongSessions, pruneGuestRuns, pruneRateLimitEvents])
    expect(cleanup).toHaveBeenCalledExactlyOnceWith(env);
});

it('runs all remaining maintenance steps even when an earlier step throws (F335)', async () => {
  vi.clearAllMocks();
  const env = {} as Env;
  const now = new Date('2026-10-14T01:17:00.000Z');
  vi.mocked(purgeGuestReplays).mockRejectedValueOnce(new Error('r2 unavailable'));
  const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  try {
    await expect(runHourlyMaintenance(env, now)).rejects.toThrow('Hourly maintenance failed in 1 step(s).');
    expect(pruneExpiredRecords).toHaveBeenCalledExactlyOnceWith(env, now);
    expect(purgeBugReports).toHaveBeenCalledExactlyOnceWith(env);
    expect(purgeLostSongSessions).toHaveBeenCalledExactlyOnceWith(env);
    expect(pruneGuestRuns).toHaveBeenCalledExactlyOnceWith(env);
    expect(pruneRateLimitEvents).toHaveBeenCalledExactlyOnceWith(env);
    expect(pruneClosedContentReports).toHaveBeenCalledExactlyOnceWith(env, now);
  } finally {
    errorSpy.mockRestore();
  }
});
