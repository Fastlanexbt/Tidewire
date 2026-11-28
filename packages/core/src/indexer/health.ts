import type { DbClient } from '@tidewire/db';

/**
 * Indexer health (BLOCKCHAIN_ARCHITECTURE.md §8): `lastBlock` (the cursor), `head` (the chain head), `lag`
 * (head − lastBlock) and `lastTickAt`. The worker writes one row per chain on every tick; `/api/health` reads it.
 * The web app and the worker are separate processes, and the database is what they share.
 */

export interface IndexerHealthInput {
  chainId: number;
  lastBlock: bigint;
  head: bigint;
  now: Date;
  /** A message (never a secret or a URL with credentials) when the tick failed. */
  error?: string;
}

export async function writeIndexerHealth(db: DbClient, input: IndexerHealthInput): Promise<void> {
  const lag = input.head > input.lastBlock ? input.head - input.lastBlock : 0n;
  const base = {
    chainId: input.chainId,
    lastBlock: input.lastBlock,
    head: input.head,
    lag,
    lastTickAt: input.now,
  };
  const error = input.error
    ? { lastError: input.error.slice(0, 300), lastErrorAt: input.now }
    : { lastError: null, lastErrorAt: null };
  await db.indexerHealth.upsert({
    where: { id: String(input.chainId) },
    create: { id: String(input.chainId), ...base, ...error },
    // A healthy tick clears the last error; a failing one keeps the previous numbers' freshness honest.
    update: { ...base, ...error },
  });
}

/**
 * Notes a failed sync on the existing health row WITHOUT touching its numbers (the cursor and head of the last good tick
 * stay as they were). Does nothing when no tick has ever succeeded: there is no row to annotate.
 */
export async function recordIndexerError(
  db: DbClient,
  input: { chainId: number; now: Date; error: string },
): Promise<void> {
  await db.indexerHealth.updateMany({
    where: { id: String(input.chainId) },
    data: { lastError: input.error.slice(0, 300), lastErrorAt: input.now },
  });
}

export interface IndexerHealthView {
  chainId: number;
  /** Strings, because block numbers are bigints and JSON has none. */
  lastBlock: string;
  head: string;
  lag: string;
  lastTickAt: string;
  /** True when the worker has not ticked for longer than `staleAfterMs` (or never). */
  stale: boolean;
  lastError: string | null;
}

export async function readIndexerHealth(
  db: DbClient,
  chainId: number,
  now: Date,
  staleAfterMs = 60_000,
): Promise<IndexerHealthView | null> {
  const row = await db.indexerHealth.findUnique({ where: { id: String(chainId) } });
  if (!row) return null;
  return {
    chainId: row.chainId,
    lastBlock: row.lastBlock.toString(),
    head: row.head.toString(),
    lag: row.lag.toString(),
    lastTickAt: row.lastTickAt.toISOString(),
    stale: now.getTime() - row.lastTickAt.getTime() > staleAfterMs,
    lastError: row.lastError,
  };
}
