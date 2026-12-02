import type { PrismaClient } from '@tidewire/db';
import { systemClock } from '../context';
import type { ChainPort, Clock, Ctx } from '../context';
import { readCursor } from '../indexer/cursor';
import { recordIndexerError } from '../indexer/health';
import { syncCtx } from './ctx';
import { Indexer } from './indexer';
import type { IndexerChain, SyncLog } from './indexer';
import { acquireSyncLease, releaseSyncLease } from './lock';
import { HOUSEKEEPING_EVERY_MS, runPeriodicWork } from './periodic';
import type { PeriodicResult } from './periodic';
import { recordSyncRun, safeMessage } from './runs';
import type { SyncTrigger } from './runs';

/**
 * `syncOnce`: ONE bounded pass of everything the always-on worker did, so it can run inside a serverless function.
 *
 *   1. take the sync lease (return at once if another sync holds it, or one started too recently);
 *   2. read the saved cursor (the router's deployment block the very first time) and index confirmed router logs in
 *      chunks up to the chain head, through the SAME `Indexer` the worker uses: events go through the state machine and
 *      the ledger, and the cursor moves in the same transaction as the events of a block;
 *   3. run the periodic work (reconcile, expiries, housekeeping) with whatever time is left;
 *   4. release the lease and write one `SyncRun` row.
 *
 * It is idempotent (every event is), safe to call concurrently and repeatedly, and resumes by itself after hours without a
 * call: the cursor is the only state. Payment truth is unchanged: only router events read from the chain move a payment to
 * a final state (CLAUDE.md rule 4); nothing here trusts a browser.
 */

export interface SyncDeps {
  db: PrismaClient;
  chainId: number;
  routers: { address: string; startBlock: bigint }[];
  chain: IndexerChain;
  /** Receipts for the reconciler. */
  chainPort: ChainPort;
  confirmations: number;
  /** Never more than this many blocks per getLogs call (QIE's RPCs reject more than 10,000). */
  maxRange: number;
  log?: SyncLog;
  clock?: Clock;
}

export interface SyncOptions {
  trigger: SyncTrigger;
  /** Stop indexing after about this many blocks (the next sync carries on). */
  maxBlocks: number;
  /** The time budget in milliseconds, for indexing plus the periodic work. */
  maxMs: number;
  /** Refuse to start if a sync started less than this long ago (the public status trigger passes about 3000). */
  minIntervalMs?: number;
  /** Run reconcile, expiries and (when due) housekeeping after indexing. Default true. */
  periodic?: boolean;
}

export type SyncResult =
  | { status: 'skipped'; reason: 'locked' | 'too_soon' }
  | {
      status: 'ok' | 'error';
      trigger: SyncTrigger;
      durationMs: number;
      blocksProcessed: bigint;
      eventsApplied: number;
      headBlock: bigint | null;
      cursorBlock: bigint | null;
      behind: boolean;
      periodic: PeriodicResult | null;
      error: string | null;
    };

const RETRIES = 2;
/** The lease outlives the time budget by this much, so a slow last query cannot lose the lock mid-write. */
const LEASE_MARGIN_MS = 30_000;

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * How long past the time budget one step may take before the sync gives up on it. The budget is only checked BETWEEN steps, so
 * a single RPC or database call that never answers would otherwise hold the function until the platform kills it (60 s), leave
 * the lease taken and write no run. A step that overruns is abandoned (its promise is left to settle by itself), the run is
 * recorded as failed with the step's name, and the next sync resumes from the saved cursor.
 */
const STEP_GRACE_MS = 3_000;
/** The closing writes (lease release, run record) get a little longer: losing them costs the diagnosis or the lease. */
const FINISH_GRACE_MS = 5_000;

class StepTimeoutError extends Error {
  constructor(step: string) {
    super(`step_timeout:${step}`);
    this.name = 'StepTimeoutError';
  }
}

async function withDeadline<T>(step: string, ms: number, work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new StepTimeoutError(step)), Math.max(1, ms));
  });
  // The abandoned promise may still reject later: keep that from becoming an unhandled rejection.
  work.catch(() => undefined);
  try {
    return await Promise.race([work, expired]);
  } finally {
    clearTimeout(timer);
  }
}

export async function syncOnce(deps: SyncDeps, options: SyncOptions): Promise<SyncResult> {
  const clock = deps.clock ?? systemClock;
  const log: SyncLog = deps.log ?? (() => undefined);
  const startedAt = clock.now();
  const t0 = startedAt.getTime();
  const elapsed = () => clock.now().getTime() - t0;
  const deadline = t0 + options.maxMs;

  const lease = await acquireSyncLease(deps.db, {
    chainId: deps.chainId,
    now: startedAt,
    leaseMs: options.maxMs + LEASE_MARGIN_MS,
    minIntervalMs: options.minIntervalMs,
  });
  if (!lease.acquired) return { status: 'skipped', reason: lease.reason };

  let ok = true;
  let error: string | null = null;
  let headBlock: bigint | null = null;
  let cursorBlock: bigint | null = null;
  let blocksProcessed = 0n;
  let eventsApplied = 0;
  let behind = false;
  let periodic: PeriodicResult | null = null;

  try {
    const ctx: Ctx = syncCtx(deps);
    const indexer = new Indexer(
      {
        chainId: deps.chainId,
        routers: deps.routers,
        confirmations: deps.confirmations,
        maxRange: Math.max(1, Math.min(deps.maxRange, options.maxBlocks)),
        pollMs: 0,
      },
      { db: deps.db, chain: deps.chain, ctx, log },
    );

    const first = deps.routers[0];
    const startCursor = first
      ? ((await readCursor(deps.db, deps.chainId, first.address)) ?? first.startBlock - 1n)
      : 0n;

    let failures = 0;
    while (clock.now().getTime() < deadline) {
      try {
        const tick = await withDeadline(
          'index',
          deadline + STEP_GRACE_MS - clock.now().getTime(),
          indexer.tick(),
        );
        failures = 0;
        headBlock = tick.head;
        cursorBlock = tick.lastBlock;
        eventsApplied += tick.eventsApplied;
        behind = tick.behind;
        blocksProcessed = tick.lastBlock > startCursor ? tick.lastBlock - startCursor : 0n;
        if (!tick.behind || blocksProcessed >= BigInt(options.maxBlocks)) break;
      } catch (e) {
        // An RPC or database error: the indexer already halved its range, so try again once or twice, then give up
        // and let the next sync resume from the saved cursor (nothing half-applied: a block's events commit with it).
        failures += 1;
        if (e instanceof StepTimeoutError || failures > RETRIES || elapsed() + 500 >= options.maxMs)
          throw e;
        await wait(300 * failures);
      }
    }

    if (options.periodic !== false && clock.now().getTime() < deadline) {
      log('sync.phase', { phase: 'periodic', afterMs: elapsed() });
      const row = await withDeadline(
        'periodic_lock_read',
        deadline + STEP_GRACE_MS - clock.now().getTime(),
        deps.db.syncLock.findUnique({ where: { id: String(deps.chainId) } }),
      );
      const due =
        !row?.lastHousekeepingAt ||
        startedAt.getTime() - row.lastHousekeepingAt.getTime() >= HOUSEKEEPING_EVERY_MS;
      periodic = await withDeadline(
        'periodic',
        deadline + STEP_GRACE_MS - clock.now().getTime(),
        runPeriodicWork(ctx, {
          deadlineMs: deadline,
          now: () => clock.now().getTime(),
          housekeeping: due,
        }),
      );
    }
  } catch (e) {
    ok = false;
    error = safeMessage(e);
    log('sync.failed', { message: error });
    await withDeadline(
      'record_error',
      FINISH_GRACE_MS,
      recordIndexerError(deps.db, {
        chainId: deps.chainId,
        now: clock.now(),
        error,
      }),
    ).catch(() => undefined);
  } finally {
    const finishedAt = clock.now();
    await withDeadline(
      'release',
      FINISH_GRACE_MS,
      releaseSyncLease(deps.db, {
        chainId: deps.chainId,
        token: lease.token,
        now: finishedAt,
        ok,
        // Housekeeping counts as done only when it actually ran (a cut-short sync leaves it due for the next one).
        housekeeping: ok && periodic !== null && periodic.housekeeping !== null,
      }),
    ).catch((e) => log('sync.release_failed', { message: safeMessage(e) }));
  }

  const durationMs = elapsed();
  // The frequent triggers (a page load every 20 s at most, the checkout poll) prune the run log on one run in ten only.
  const frequent = options.trigger === 'page' || options.trigger === 'status';
  await withDeadline(
    'record_run',
    FINISH_GRACE_MS,
    recordSyncRun(
      deps.db,
      {
        chainId: deps.chainId,
        trigger: options.trigger,
        startedAt,
        durationMs,
        ok,
        blocksProcessed,
        eventsApplied,
        headBlock,
        cursorBlock,
        periodic: periodic ? (periodic as unknown as Record<string, unknown>) : null,
        error,
      },
      { prune: !frequent || Math.random() < 0.1 },
    ),
  ).catch((e) => log('sync.record_failed', { message: safeMessage(e) }));

  return {
    status: ok ? 'ok' : 'error',
    trigger: options.trigger,
    durationMs,
    blocksProcessed,
    eventsApplied,
    headBlock,
    cursorBlock,
    behind,
    periodic,
    error,
  };
}
