import type { DbClient } from '@tidewire/db';
import { lockId } from './lock';

/**
 * What `/api/health` and the opportunistic trigger need to know about the sync, from three small reads.
 *
 * "Stale" means the sync has not succeeded for `STALE_AFTER_MS` (the free 15-minute pinger can be late, GitHub schedules
 * often are, so 45 minutes, three missed runs, is the point where something is really wrong) or the cursor is
 * `STALE_LAG_BLOCKS` behind the head.
 */

export const STALE_AFTER_MS = 45 * 60_000;
export const STALE_LAG_BLOCKS = 5_000n;

export interface SyncStatus {
  /** The cursor: the last block fully processed. */
  cursorBlock: string | null;
  /** The chain head at the last tick. */
  headBlock: string | null;
  lag: string | null;
  /** The last sync that finished without an error. */
  lastSuccessfulSyncAt: string | null;
  /** Seconds since that (null when there has never been one). */
  ageSeconds: number | null;
  stale: boolean;
  lastError: string | null;
  lastRun: {
    at: string;
    trigger: string;
    ok: boolean;
    durationMs: number;
    blocksProcessed: string;
    eventsApplied: number;
    error: string | null;
  } | null;
}

export function isStale(input: { ageMs: number | null; lag: bigint | null }): boolean {
  if (input.ageMs === null) return true;
  if (input.ageMs > STALE_AFTER_MS) return true;
  return input.lag !== null && input.lag > STALE_LAG_BLOCKS;
}

export async function readSyncStatus(
  db: DbClient,
  chainId: number,
  now: Date,
): Promise<SyncStatus> {
  const [health, lock, run] = await Promise.all([
    db.indexerHealth.findUnique({ where: { id: String(chainId) } }),
    db.syncLock.findUnique({ where: { id: lockId(chainId) } }),
    db.syncRun.findFirst({ where: { chainId }, orderBy: { startedAt: 'desc' } }),
  ]);
  const okAt = lock?.lastOkAt ?? null;
  const ageMs = okAt ? now.getTime() - okAt.getTime() : null;
  return {
    cursorBlock: health ? health.lastBlock.toString() : null,
    headBlock: health ? health.head.toString() : null,
    lag: health ? health.lag.toString() : null,
    lastSuccessfulSyncAt: okAt ? okAt.toISOString() : null,
    ageSeconds: ageMs === null ? null : Math.max(0, Math.round(ageMs / 1000)),
    stale: isStale({ ageMs, lag: health ? health.lag : null }),
    lastError: health?.lastError ?? null,
    lastRun: run
      ? {
          at: run.startedAt.toISOString(),
          trigger: run.trigger,
          ok: run.ok,
          durationMs: run.durationMs,
          blocksProcessed: run.blocksProcessed.toString(),
          eventsApplied: run.eventsApplied,
          error: run.error,
        }
      : null,
  };
}

/** True when the last successful sync is older than `olderThanMs` (or there has never been one). */
export async function syncIsOlderThan(
  db: DbClient,
  chainId: number,
  now: Date,
  olderThanMs: number,
): Promise<boolean> {
  const lock = await db.syncLock.findUnique({
    where: { id: lockId(chainId) },
    select: { lastOkAt: true, lockedUntil: true },
  });
  // A sync that is running right now counts as fresh: do not pile another on top.
  if (lock?.lockedUntil && lock.lockedUntil.getTime() > now.getTime()) return false;
  if (!lock?.lastOkAt) return true;
  return now.getTime() - lock.lastOkAt.getTime() > olderThanMs;
}
