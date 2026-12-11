import type { Env } from '../core/types';
import { pruneRateLimitEvents } from '../core/rateLimit';
import { purgeBugReports } from '../bugReports/routes';
import { purgeGuestReplays } from '../guestReplay/frames';
import { pruneGuestRuns } from '../guestRuns/attempts';
import { purgeLostSongSessions } from '../lostSongs/routes';
import { pruneExpiredRecords } from './pruneExpired';
import { pruneClosedContentReports } from '../reports/routes';
import { checkDatabaseSize } from './databaseSize';

export async function runHourlyMaintenance(env: Env, date: Date): Promise<void> {
  // First and on its own: a ballooning table is the likeliest reason a cleanup step below fails.
  try {
    await checkDatabaseSize(env, date);
  } catch (error) {
    console.error(JSON.stringify({ event: 'database-size-check-failed', error: error instanceof Error ? error.message : String(error) }));
  }

  const steps: Array<[string, () => Promise<unknown>]> = [
    ['prune-expired-records', () => pruneExpiredRecords(env, date)],
    ['purge-guest-replays', () => purgeGuestReplays(env, date.toISOString())],
    ['purge-bug-reports', () => purgeBugReports(env)],
    ['purge-lost-song-sessions', () => purgeLostSongSessions(env)],
    ['prune-guest-runs', () => pruneGuestRuns(env)],
    ['prune-rate-limit-events', () => pruneRateLimitEvents(env)],
    ['prune-closed-content-reports', () => pruneClosedContentReports(env, date)],
  ];

  const failures: unknown[] = [];
  for (const [step, run] of steps) {
    try {
      await run();
    } catch (error) {
      failures.push(error);
      console.error(JSON.stringify({
        event: 'hourly-maintenance-step-failed',
        step,
        error: error instanceof Error ? error.message : String(error),
      }));
    }
  }
  if (failures.length > 0) {
    const error = new Error(`Hourly maintenance failed in ${failures.length} step(s).`);
    (error as Error & { errors?: unknown[] }).errors = failures;
    throw error;
  }
}
