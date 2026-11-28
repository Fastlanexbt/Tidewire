import type { PrismaClient } from '@tidewire/db';
import type { Ctx } from '../context';
import { advanceCursor, readCursor, resetCursor } from '../indexer/cursor';
import { writeIndexerHealth } from '../indexer/health';
import { applyBlockEvents } from '../payments/apply-block';
import type { ApplyEventResult } from '../payments/apply-event';
import type { RouterEvent } from '../payments/types';
import { decodeRouterLog } from './decode';
import type { RawRouterLog } from './decode';

/** One line per event, as `(message, fields)`. Never pass secrets in `fields`. */
export type SyncLog = (message: string, fields?: Record<string, unknown>) => void;

/**
 * THE CHAIN INDEXER (SYSTEM_ARCHITECTURE.md §6, BLOCKCHAIN_ARCHITECTURE.md §8). It turns confirmed router logs into
 * payment state, and it is the ONLY thing that can complete a payment (CLAUDE.md rule 4).
 *
 *   every poll:  head = block number;  safe = head − CONFIRMATIONS
 *                fetch router logs for  (cursor, min(safe, cursor + range)]
 *                per block that has events, in ONE database transaction:
 *                    applyChainEvent(event) for EVERY router event in the block  +  advance the cursor to that block
 *                then advance the cursor over the empty tail
 *
 * Because the events and the cursor commit together, a crash can neither skip events nor leave the cursor behind
 * work that was applied; replaying a range is harmless (applyChainEvent is idempotent). On an RPC error the range
 * is halved (down to 1 block) and the loop backs off exponentially, up to 30 s; the viem fallback transport
 * rotates through the endpoints in the measured order (rpc5, rpc1, rpc2, rpc3, rpc4).
 */

export interface IndexerChain {
  getBlockNumber(): Promise<bigint>;
  /** Decoded router logs for [from, to] (inclusive) of one contract. */
  getRouterLogs(address: string, from: bigint, to: bigint): Promise<RawRouterLog[]>;
  getBlockTime(blockNumber: bigint): Promise<Date>;
}

export interface IndexerConfig {
  /** Default true: the lines of a batch in one block are applied in bulk (see applyBlockEvents). False: one at a time. */
  bulkBatchLines?: boolean;
  chainId: number;
  /** The routers to read, each with the block to start from the first time (its deployment block). */
  routers: { address: string; startBlock: bigint }[];
  confirmations: number;
  /** Never more than this many blocks per getLogs call (QIE's RPCs reject more than 10,000). */
  maxRange: number;
  pollMs: number;
  /** The longest wait after repeated failures. */
  maxBackoffMs?: number;
}

export interface IndexerDeps {
  db: PrismaClient;
  chain: IndexerChain;
  /** The service context events are applied under (its db is replaced by the transaction's). */
  ctx: Ctx;
  log: SyncLog;
  sleep?: (ms: number) => Promise<void>;
}

export interface TickResult {
  head: bigint;
  /** The cursor after the tick (the lowest across routers). */
  lastBlock: bigint;
  eventsApplied: number;
  results: ApplyEventResult['kind'][];
  /** True when more confirmed blocks remain, so the caller should not wait before the next tick. */
  behind: boolean;
}

const HARD_CAP = 10_000n;
const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export class Indexer {
  private running = false;
  private loop: Promise<void> | null = null;
  private range: bigint;
  private failures = 0;
  private head = 0n;
  private lastBlock = 0n;
  private readonly sleep: (ms: number) => Promise<void>;
  /** The cursors this instance has read or written, so a tick does not spend a database round trip re-reading them. */
  private readonly cursors = new Map<string, bigint>();

  constructor(
    private readonly config: IndexerConfig,
    private readonly deps: IndexerDeps,
  ) {
    const max = BigInt(config.maxRange);
    if (max < 1n || max > HARD_CAP) {
      throw new RangeError(
        'INDEXER_MAX_RANGE must be between 1 and 10000 (QIE RPCs reject larger getLogs spans)',
      );
    }
    this.range = max;
    this.sleep = deps.sleep ?? defaultSleep;
  }

  /** The block range the next tick will ask for at most (shrinks on errors, recovers on success). */
  get currentRange(): bigint {
    return this.range;
  }

  /** One pass over every router. Throws on an RPC or database error (the loop turns that into a backoff). */
  async tick(): Promise<TickResult> {
    const { chain, db, ctx } = this.deps;
    const head = await chain.getBlockNumber();
    const safe = head - BigInt(this.config.confirmations);
    const blockTimes = new Map<bigint, Date>();
    const blockTime = async (n: bigint): Promise<Date> => {
      let t = blockTimes.get(n);
      if (!t) {
        t = await chain.getBlockTime(n);
        blockTimes.set(n, t);
      }
      return t;
    };

    const results: ApplyEventResult['kind'][] = [];
    let behind = false;
    let lowest: bigint | null = null;

    for (const router of this.config.routers) {
      const stored =
        this.cursors.get(router.address) ??
        (await readCursor(db, this.config.chainId, router.address));
      let last = stored ?? router.startBlock - 1n;
      if (last > head) {
        // The chain is BEHIND the cursor: it was reset (a local Hardhat node restarted with the same addresses).
        // Nothing past the head exists, so start again from the router's first block; replaying is harmless.
        this.deps.log('indexer.cursor_ahead_of_chain', {
          cursor: last.toString(),
          head: head.toString(),
          router: router.address,
        });
        last = router.startBlock - 1n;
        await resetCursor(db, {
          chainId: this.config.chainId,
          contract: router.address,
          lastBlock: last,
        });
        this.cursors.set(router.address, last);
      }
      if (safe > last) {
        const from = last + 1n;
        const span = this.range;
        const to = from + span - 1n < safe ? from + span - 1n : safe;

        let logs: RawRouterLog[];
        try {
          logs = await chain.getRouterLogs(router.address, from, to);
        } catch (error) {
          this.cursors.clear();
          // Halve the range (a smaller span is what a struggling RPC can answer) and let the caller back off.
          this.range = span > 1n ? span / 2n : 1n;
          throw error;
        }

        // Group by block, in chain order: logs inside a block keep their log index order.
        const events = new Map<bigint, RouterEvent[]>();
        for (const log of [...logs].sort(byPosition)) {
          if (log.blockNumber === null) continue;
          const event = decodeRouterLog(log, {
            chainId: this.config.chainId,
            contract: router.address,
            blockTime: await blockTime(log.blockNumber),
          });
          if (!event) continue;
          events.set(log.blockNumber, [...(events.get(log.blockNumber) ?? []), event]);
        }

        for (const [block, list] of [...events.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
          await db.$transaction(
            async (tx) => {
              const inner: Ctx = { ...ctx, db: tx };
              const applied = await applyBlockEvents(inner, list, {
                bulkBatchLines: this.config.bulkBatchLines,
              });
              list.forEach((event, i) => {
                const result = applied[i] as (typeof applied)[number];
                results.push(result.kind);
                this.deps.log('indexer.event', {
                  event: event.eventName,
                  block: block.toString(),
                  result: result.kind,
                });
              });
              await advanceCursor(tx, {
                chainId: this.config.chainId,
                contract: router.address,
                lastBlock: block,
              });
            },
            // A block's events are ONE transaction (the cursor moves with them). A batch is up to 200 lines in one block, so the allowance grows with the events: a settlement is about a dozen queries, and a hosted database is hundreds of milliseconds away from a laptop.
            { maxWait: 10_000, timeout: Math.min(120_000 + list.length * 15_000, 1_800_000) },
          );
        }
        await advanceCursor(db, {
          chainId: this.config.chainId,
          contract: router.address,
          lastBlock: to,
        });
        last = to;
        this.cursors.set(router.address, to);
        if (this.range < BigInt(this.config.maxRange)) {
          this.range =
            this.range * 2n > BigInt(this.config.maxRange)
              ? BigInt(this.config.maxRange)
              : this.range * 2n;
        }
        if (safe > last) behind = true;
      }
      lowest = lowest === null || last < lowest ? last : lowest;
    }

    this.head = head;
    this.lastBlock = lowest ?? 0n;
    this.failures = 0;
    await this.writeHealth();
    return { head, lastBlock: this.lastBlock, eventsApplied: results.length, results, behind };
  }

  private async writeHealth(error?: string): Promise<void> {
    try {
      await writeIndexerHealth(this.deps.db, {
        chainId: this.config.chainId,
        lastBlock: this.lastBlock,
        head: this.head,
        now: this.deps.ctx.clock.now(),
        error,
      });
    } catch (e) {
      this.deps.log('indexer.health_failed', { message: message(e) });
    }
  }

  /** Starts the poll loop (idempotent). */
  start(): void {
    if (this.running) return;
    this.running = true;
    this.loop = this.run();
  }

  /** Stops after the tick in progress finishes (its transaction commits or rolls back whole). */
  async stop(): Promise<void> {
    this.running = false;
    await this.loop;
    this.loop = null;
  }

  private async run(): Promise<void> {
    const maxBackoff = this.config.maxBackoffMs ?? 30_000;
    while (this.running) {
      let wait = this.config.pollMs;
      try {
        const tick = await this.tick();
        if (tick.behind) wait = 0;
      } catch (error) {
        this.cursors.clear(); // read the database's cursor again: it is the truth after any failure
        this.failures += 1;
        wait = Math.min(maxBackoff, this.config.pollMs * 2 ** Math.min(this.failures, 10));
        this.deps.log('indexer.tick_failed', {
          message: message(error),
          failures: this.failures,
          nextRange: this.range.toString(),
          retryInMs: wait,
        });
        await this.writeHealth(message(error));
      }
      if (this.running && wait > 0) await this.sleep(wait);
    }
  }
}

function byPosition(a: RawRouterLog, b: RawRouterLog): number {
  const ab = a.blockNumber ?? 0n;
  const bb = b.blockNumber ?? 0n;
  if (ab !== bb) return ab < bb ? -1 : 1;
  return (a.logIndex ?? 0) - (b.logIndex ?? 0);
}

/** A short, credential-free description of an error (RPC URLs and connection strings are cut out). */
function message(error: unknown): string {
  const text = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  return text
    .replace(/https?:\/\/\S+/g, '<url>')
    .replace(/postgres(ql)?:\/\/\S+/g, '<url>')
    .slice(0, 300);
}
