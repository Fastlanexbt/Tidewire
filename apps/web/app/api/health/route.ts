import { readIndexerHealth } from '@tidewire/core';
import pkg from '../../../package.json';
import { getApiDeps } from '@/lib/api';

// No auth, no secrets: the app version, the deployed commit, and how far the worker's indexer has got.
export const dynamic = 'force-dynamic';

/** The indexer's own numbers (lastBlock, head, lag, lastTickAt), or null if there is nothing to report yet. */
async function indexerHealth() {
  try {
    const deps = getApiDeps();
    // The app is healthy even if the database is slow: never let this hold the answer for long.
    return await Promise.race([
      readIndexerHealth(deps.db, deps.chainId, deps.clock.now()),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 2000)),
    ]);
  } catch {
    return null;
  }
}

export async function GET() {
  return Response.json({
    ok: true,
    version: pkg.version,
    // `||` (not `??`) so a blank value counts as unset.
    commit: process.env.VERCEL_GIT_COMMIT_SHA || process.env.GIT_COMMIT_SHA || 'dev',
    indexer: await indexerHealth(),
  });
}
