import type { DbClient } from '@tidewire/db';

/**
 * The sync's lock: a LEASE in the `SyncLock` table (one row per chain). One atomic UPDATE takes it, so two functions
 * that start at the same moment cannot both win; a function that crashes simply lets the lease expire. This is used
 * instead of a session-level Postgres advisory lock because Prisma on a pooled connection (Neon's pooler) does not keep
 * one database session between queries, so a session lock could be released, or never be released, without anyone knowing.
 *
 * `minIntervalMs` also spaces out syncs: the public status trigger passes about 3 seconds, so however many checkouts
 * are open and however fast they poll, at most one sync starts per interval.
 */

export const lockId = (chainId: number): string => String(chainId);

export type LeaseResult =
  | { acquired: true; token: string; startedAt: Date }
  | { acquired: false; reason: 'locked' | 'too_soon' };

export async function acquireSyncLease(
  db: DbClient,
  input: { chainId: number; now: Date; leaseMs: number; minIntervalMs?: number },
): Promise<LeaseResult> {
  const id = lockId(input.chainId);
  const token = globalThis.crypto.randomUUID();
  const until = new Date(input.now.getTime() + input.leaseMs);
  const earliestStart = new Date(input.now.getTime() - (input.minIntervalMs ?? 0));
  const where = {
    id,
    AND: [
      { OR: [{ lockedUntil: null }, { lockedUntil: { lt: input.now } }] },
      { OR: [{ lastStartedAt: null }, { lastStartedAt: { lte: earliestStart } }] },
    ],
  };
  const take = () =>
    db.syncLock.updateMany({
      where,
      data: { lockedUntil: until, lockedBy: token, lastStartedAt: input.now },
    });

  if ((await take()).count === 1) return { acquired: true, token, startedAt: input.now };

  const row = await db.syncLock.findUnique({ where: { id } });
  if (!row) {
    // First ever sync for this chain: create the row (a concurrent creator is fine) and try once more.
    await db.syncLock.createMany({ data: [{ id }], skipDuplicates: true });
    if ((await take()).count === 1) return { acquired: true, token, startedAt: input.now };
    return { acquired: false, reason: 'locked' };
  }
  const held = row.lockedUntil !== null && row.lockedUntil.getTime() >= input.now.getTime();
  // "too_soon" only when a spacing interval was asked for and the last start is inside it. Anything else is a lease
  // someone else holds or is taking at this very moment (a first-ever race can read the row before its winner has
  // written the lease), which is "locked".
  const tooSoon =
    !held &&
    (input.minIntervalMs ?? 0) > 0 &&
    row.lastStartedAt !== null &&
    row.lastStartedAt.getTime() > earliestStart.getTime();
  return { acquired: false, reason: tooSoon ? 'too_soon' : 'locked' };
}

/** Gives the lease back (only if this caller still holds it) and records when the sync finished. */
export async function releaseSyncLease(
  db: DbClient,
  input: { chainId: number; token: string; now: Date; ok: boolean; housekeeping?: boolean },
): Promise<void> {
  await db.syncLock.updateMany({
    where: { id: lockId(input.chainId), lockedBy: input.token },
    data: {
      lockedUntil: null,
      lockedBy: null,
      lastFinishedAt: input.now,
      ...(input.ok ? { lastOkAt: input.now } : {}),
      ...(input.housekeeping ? { lastHousekeepingAt: input.now } : {}),
    },
  });
}
