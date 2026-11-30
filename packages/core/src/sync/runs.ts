import type { DbClient } from '@tidewire/db';

/**
 * A short log of sync runs (table `SyncRun`). Vercel Hobby keeps runtime logs for about an hour, so this is how a sync is
 * debugged afterwards. Only the newest few hundred rows are kept. Never holds secrets, URLs or request bodies.
 */

export const KEEP_SYNC_RUNS = 1000;

export type SyncTrigger = 'cron' | 'pinger' | 'status' | 'page' | 'admin' | 'test';

export interface SyncRunRecord {
  chainId: number;
  trigger: SyncTrigger;
  startedAt: Date;
  durationMs: number;
  ok: boolean;
  blocksProcessed: bigint;
  eventsApplied: number;
  headBlock: bigint | null;
  cursorBlock: bigint | null;
  periodic: Record<string, unknown> | null;
  error: string | null;
}

export async function recordSyncRun(
  db: DbClient,
  run: SyncRunRecord,
  /** False skips the pruning queries (the frequent page and status syncs prune on about one run in ten). Default true. */
  options: { prune?: boolean } = {},
): Promise<void> {
  await db.syncRun.create({
    data: {
      chainId: run.chainId,
      trigger: run.trigger,
      startedAt: run.startedAt,
      durationMs: run.durationMs,
      ok: run.ok,
      blocksProcessed: run.blocksProcessed,
      eventsApplied: run.eventsApplied,
      headBlock: run.headBlock,
      cursorBlock: run.cursorBlock,
      periodic: (run.periodic ?? undefined) as never,
      error: run.error?.slice(0, 300) ?? null,
    },
  });
  if (options.prune === false) return;
  // Keep the newest KEEP_SYNC_RUNS rows.
  const oldest = await db.syncRun.findMany({
    orderBy: { startedAt: 'desc' },
    skip: KEEP_SYNC_RUNS,
    take: 1,
    select: { startedAt: true },
  });
  const cutoff = oldest[0];
  if (cutoff) await db.syncRun.deleteMany({ where: { startedAt: { lte: cutoff.startedAt } } });
}

/** A short, credential-free description of an error (RPC URLs and connection strings are cut out). */
export function safeMessage(error: unknown): string {
  const text = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  return text
    .replace(/https?:\/\/\S+/g, '<url>')
    .replace(/postgres(ql)?:\/\/\S+/g, '<url>')
    .slice(0, 300);
}
