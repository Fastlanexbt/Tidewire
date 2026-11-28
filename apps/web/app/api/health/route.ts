import { readSyncStatus } from '@tidewire/core/sync';
import type { SyncStatus } from '@tidewire/core/sync';
import { getApiDeps } from '@/lib/api';

// No auth, no secrets: whether the web app and the database are up, how far the payment sync has got, and the deployed commit.
export const dynamic = 'force-dynamic';

// Long enough for a suspended Neon compute to wake up (a second or two) so the first health check after idle is not a false
// alarm; short enough that a genuinely unreachable database is reported as 503 rather than hanging.
const DB_TIMEOUT_MS = 8000;

/** The sync's numbers, or null when the database did not answer in time. Never throws and never holds the answer for long. */
async function syncStatus(): Promise<SyncStatus | null> {
  try {
    const deps = getApiDeps();
    return await Promise.race([
      readSyncStatus(deps.db, deps.chainId, deps.clock.now()),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), DB_TIMEOUT_MS)),
    ]);
  } catch {
    return null;
  }
}

/**
 * GET /api/health: `ok` (the web app answered), `database.reachable`, the indexer's cursor block, the chain head block,
 * the lag, the time of the last successful sync and `stale`. 503 when the database is unreachable; a stale sync is reported
 * in the body (a monitor or the smoke test decides what to do) but is not an outage by itself.
 */
export async function GET() {
  const sync = await syncStatus();
  const body = {
    ok: true,
    // `||` (not `??`) so a blank value counts as unset. Only the commit hash: no versions, no environment names.
    commit: (process.env.VERCEL_GIT_COMMIT_SHA || process.env.GIT_COMMIT_SHA || 'dev').slice(0, 12),
    database: { reachable: sync !== null },
    indexer: sync,
    stale: sync === null ? true : sync.stale,
  };
  return Response.json(body, {
    status: sync === null ? 503 : 200,
    headers: { 'cache-control': 'no-store' },
  });
}
