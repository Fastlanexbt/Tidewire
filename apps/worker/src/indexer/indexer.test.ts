import type { Ctx, JobQueue, JobSpec } from '@tidewire/core';
import type { PrismaClient } from '@tidewire/db';
import { createTestDb } from '@tidewire/db/testing';
import {
  createOrgFixture,
  createVerifiedWallet,
  makeCtx,
  newPayment,
  randomAddress,
  randomTxHash,
} from '@tidewire/core/testing';
import type { OrgFixture } from '@tidewire/core/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { RawRouterLog } from './decode';
import { Indexer } from './indexer';
import type { IndexerChain, IndexerConfig } from './indexer';

/** The indexer against a FAKE chain (no node) and the TEST database: confirmations, ranges, atomicity, replay. */

const TOKEN = '0x5FbDB2315678afecb367f032d93F642f64180aa3';
const ZERO = `0x${'0'.repeat(64)}`;

let db: PrismaClient;
let org: OrgFixture;
let sender: string;
beforeAll(async () => {
  db = createTestDb();
  org = await createOrgFixture(db);
  sender = randomAddress();
  await createVerifiedWallet(db, org.orgId, sender);
});
afterAll(async () => {
  await db.$disconnect();
});

class FakeChain implements IndexerChain {
  head = 0n;
  logs: RawRouterLog[] = [];
  calls: { from: bigint; to: bigint }[] = [];
  failNext = 0;
  async getBlockNumber() {
    return this.head;
  }
  async getRouterLogs(_address: string, from: bigint, to: bigint) {
    this.calls.push({ from, to });
    if (this.failNext > 0) {
      this.failNext -= 1;
      throw new Error('HttpRequestError: request to https://rpc.example.test failed');
    }
    return this.logs.filter((l) => (l.blockNumber ?? 0n) >= from && (l.blockNumber ?? 0n) <= to);
  }
  async getBlockTime() {
    return new Date('2026-11-25T10:00:00Z');
  }
}

const config = (over: Partial<IndexerConfig> = {}): IndexerConfig => ({
  chainId: 31337,
  // A router address of its own per test, so cursors never collide.
  routers: [{ address: randomAddress(), startBlock: 1n }],
  confirmations: 3,
  maxRange: 2000,
  pollMs: 10,
  ...over,
});

const user = () =>
  ({
    kind: 'user',
    userId: org.userIds.owner as string,
    role: 'OWNER',
    emailVerified: true,
  }) as const;

async function payout(amount = 10_000_000n) {
  const t = makeCtx(db, user(), org.orgId);
  return newPayment(t, org.orgId, {
    direction: 'OUT',
    kind: 'PAYOUT',
    initialStatus: 'AWAITING_FUNDING',
    feeBps: 0,
    amountUnits: amount,
    beneficiaryAddress: randomAddress(),
  });
}

const payoutLog = (
  p: { ref: string; beneficiaryAddress: string },
  block: bigint,
  index = 0,
  over: Record<string, unknown> = {},
): RawRouterLog => ({
  eventName: 'PayoutSettled',
  args: {
    ref: p.ref,
    sender,
    recipient: p.beneficiaryAddress,
    token: TOKEN,
    amount: 10_000_000n,
    fee: 0n,
    batchRef: ZERO,
    ...over,
  },
  transactionHash: randomTxHash(),
  logIndex: index,
  blockNumber: block,
});

function make(chain: FakeChain, over: Partial<IndexerConfig> = {}, jobs?: JobQueue) {
  const t = makeCtx(db, { kind: 'indexer' });
  const ctx: Ctx = jobs ? { ...t.ctx, jobs } : t.ctx;
  const lines: string[] = [];
  const cfg = config(over);
  const indexer = new Indexer(cfg, {
    db,
    chain,
    ctx,
    log: (m) => void lines.push(m),
    sleep: async () => undefined,
  });
  return { indexer, cfg, lines };
}
const status = async (id: string) => (await db.payment.findUniqueOrThrow({ where: { id } })).status;
const cursor = async (address: string) =>
  (await db.chainCursor.findUnique({ where: { id: `31337:${address.toLowerCase()}` } }))
    ?.lastBlock ?? null;

describe('confirmations', () => {
  it('applies a block only once CONFIRMATIONS blocks are on top of it, then completes the payout', async () => {
    const chain = new FakeChain();
    const p = await payout();
    chain.logs = [payoutLog(p, 10n)];
    const { indexer, cfg } = make(chain);

    chain.head = 12n; // block 10 has only 2 confirmations on top of it: safe = 9
    expect((await indexer.tick()).eventsApplied).toBe(0);
    expect(await status(p.id)).toBe('AWAITING_FUNDING');
    expect(await cursor(cfg.routers[0]!.address)).toBe(9n);

    chain.head = 13n; // safe = 10: the block is final enough
    const tick = await indexer.tick();
    expect(tick.eventsApplied).toBe(1);
    expect(tick.results).toEqual(['settled']);
    expect(await status(p.id)).toBe('COMPLETED');
    expect(await cursor(cfg.routers[0]!.address)).toBe(10n);
  });

  it('writes the health numbers (lastBlock, head, lag, lastTickAt) every tick', async () => {
    const chain = new FakeChain();
    chain.head = 20n;
    const { indexer } = make(chain);
    await indexer.tick();
    const h = await db.indexerHealth.findUniqueOrThrow({ where: { id: '31337' } });
    expect(h).toMatchObject({ head: 20n, lastBlock: 17n, lag: 3n });
    expect(h.lastTickAt).toBeInstanceOf(Date);
  });
});

describe('ranges', () => {
  it('never asks for more than maxRange blocks, in contiguous windows, and refuses a range above the 10,000 cap', async () => {
    const chain = new FakeChain();
    chain.head = 33n; // safe = 30
    const { indexer } = make(chain, { maxRange: 10 });
    const first = await indexer.tick();
    expect(first.behind).toBe(true);
    await indexer.tick();
    await indexer.tick();
    expect(chain.calls).toEqual([
      { from: 1n, to: 10n },
      { from: 11n, to: 20n },
      { from: 21n, to: 30n },
    ]);
    expect(chain.calls.every((c) => c.to - c.from + 1n <= 10n)).toBe(true);

    expect(
      () =>
        new Indexer(config({ maxRange: 10_001 }), {
          db,
          chain,
          ctx: makeCtx(db, { kind: 'indexer' }).ctx,
          log: () => undefined,
        }),
    ).toThrow(/10000/);
    expect(
      () =>
        new Indexer(config({ maxRange: 0 }), {
          db,
          chain,
          ctx: makeCtx(db, { kind: 'indexer' }).ctx,
          log: () => undefined,
        }),
    ).toThrow(/10000/);
  });

  it('halves the range after an RPC error (down to 1 block) and doubles it back after successes', async () => {
    const chain = new FakeChain();
    chain.head = 1_000n;
    const { indexer } = make(chain, { maxRange: 64 });
    chain.failNext = 3;
    for (let i = 0; i < 3; i++) await expect(indexer.tick()).rejects.toThrow();
    expect(indexer.currentRange).toBe(8n); // 64 → 32 → 16 → 8
    expect(chain.calls.map((c) => c.to - c.from + 1n)).toEqual([64n, 32n, 16n]);
    await indexer.tick();
    expect(indexer.currentRange).toBe(16n);
    await indexer.tick();
    await indexer.tick();
    await indexer.tick();
    expect(indexer.currentRange).toBe(64n); // back at the maximum, never above it
    chain.failNext = 20;
    const { indexer: small } = make(chain, { maxRange: 2 });
    for (let i = 0; i < 4; i++) await expect(small.tick()).rejects.toThrow();
    expect(small.currentRange).toBe(1n);
  });
});

describe('the loop backs off exponentially and keeps going', () => {
  it('waits pollMs × 2^failures up to the maximum, records a URL-free error, and recovers', async () => {
    const chain = new FakeChain();
    chain.head = 50n;
    chain.failNext = 6;
    const waits: number[] = [];
    const t = makeCtx(db, { kind: 'indexer' });
    const lines: Record<string, unknown>[] = [];
    let enough!: () => void;
    const done = new Promise<void>((resolve) => (enough = resolve));
    const indexer = new Indexer(config({ pollMs: 1000, maxBackoffMs: 10_000 }), {
      db,
      chain,
      ctx: t.ctx,
      log: (m, f) => void lines.push({ m, ...f }),
      sleep: async (ms) => {
        waits.push(ms);
        if (waits.length >= 8) enough();
      },
    });
    indexer.start();
    await done;
    await indexer.stop(); // The first six ticks fail (2s, 4s, 8s, then capped at 10s), then the tick works and the normal poll interval returns.
    expect(waits.slice(0, 6)).toEqual([2000, 4000, 8000, 10_000, 10_000, 10_000]);
    expect(waits[6]).toBe(1000);
    const failed = lines.find((l) => l.m === 'indexer.tick_failed');
    expect(String(failed?.message)).toContain('<url>');
    expect(String(failed?.message)).not.toMatch(/https?:/);
    const health = await db.indexerHealth.findUniqueOrThrow({ where: { id: '31337' } });
    expect(health.lastError === null || !/https?:/.test(health.lastError)).toBe(true);
  });
});

describe('atomicity: the events of a block and the cursor commit together', () => {
  it('a failure on the second event of a block rolls back the first AND leaves the cursor behind; the retry applies both', async () => {
    const chain = new FakeChain();
    const a = await payout();
    const b = await payout();
    chain.logs = [payoutLog(a, 5n, 0), payoutLog(b, 5n, 1)];
    chain.head = 8n;

    let enqueued = 0;
    let broken = true;
    const jobs: JobQueue = {
      async enqueue(_db: unknown, _job: JobSpec) {
        enqueued += 1;
        // The 2nd transition's outbox write fails: that transition throws inside the block's transaction.
        if (broken && enqueued >= 3) throw new Error('queue down');
      },
    };
    const { indexer, cfg } = make(chain, {}, jobs);
    await expect(indexer.tick()).rejects.toThrow('queue down');
    expect(await status(a.id)).toBe('AWAITING_FUNDING'); // rolled back with the block
    expect(await status(b.id)).toBe('AWAITING_FUNDING');
    expect(await cursor(cfg.routers[0]!.address)).toBeNull(); // not advanced past the unapplied block
    expect(await db.chainEvent.count({ where: { ref: { in: [a.ref, b.ref] } } })).toBe(0);

    broken = false;
    const retry = await indexer.tick();
    expect(retry.results).toEqual(['settled', 'settled']);
    expect(await status(a.id)).toBe('COMPLETED');
    expect(await status(b.id)).toBe('COMPLETED');
    expect(await cursor(cfg.routers[0]!.address)).toBe(5n);
  });
});

describe('replay is harmless', () => {
  it('re-reading blocks that were already applied changes nothing (no second ChainEvent, ledger or event)', async () => {
    const chain = new FakeChain();
    const p = await payout();
    chain.logs = [payoutLog(p, 3n)];
    chain.head = 9n;
    const { indexer, cfg } = make(chain);
    await indexer.tick();
    expect(await status(p.id)).toBe('COMPLETED');
    const counts = async () => ({
      events: await db.chainEvent.count({ where: { ref: p.ref } }),
      payEvents: await db.paymentEvent.count({ where: { paymentId: p.id } }),
      ledger: await db.ledgerTransaction.count({ where: { paymentId: p.id } }),
    });
    const before = await counts();
    expect(before.ledger).toBeGreaterThan(0);

    await db.chainCursor.delete({
      where: { id: `31337:${cfg.routers[0]!.address.toLowerCase()}` },
    }); // forget everything
    // A fresh worker (a restart) reads the database's cursor, which was wiped: it replays from the start.
    const again = await make(chain, { routers: cfg.routers }).indexer.tick();
    expect(again.results).toEqual(['already_applied']);
    expect(await counts()).toEqual(before);
  });
});

describe('every router event goes through applyChainEvent', () => {
  it('a BatchSettled event is recorded, an unknown ref is recorded as unknown_ref, a wrong amount is mismatch_seen (status unchanged)', async () => {
    const chain = new FakeChain();
    const p = await payout();
    chain.logs = [
      payoutLog(p, 2n, 0, { amount: 3_000_000n }), // wrong amount
      payoutLog({ ref: randomTxHash(), beneficiaryAddress: randomAddress() }, 2n, 1), // nobody's ref
      {
        eventName: 'BatchSettled',
        args: {
          batchRef: randomTxHash(),
          sender,
          token: TOKEN,
          totalAmount: 5n,
          totalFee: 0n,
          count: 2n,
        },
        transactionHash: randomTxHash(),
        logIndex: 2,
        blockNumber: 2n,
      },
    ];
    chain.head = 6n;
    const { indexer } = make(chain);
    const tick = await indexer.tick();
    expect(tick.results).toEqual(['mismatch_seen', 'unknown_ref', 'batch_recorded']);
    expect(await status(p.id)).toBe('AWAITING_FUNDING'); // a stray amount never freezes or completes it
  });
});

describe('a chain that was reset behind the cursor', () => {
  it('notices a cursor ahead of the head (a restarted local node), warns, and indexes from the start again', async () => {
    const chain = new FakeChain();
    const p = await payout();
    chain.logs = [payoutLog(p, 4n)];
    chain.head = 9n;
    const { indexer, cfg, lines } = make(chain);
    // A cursor left over from a previous incarnation of the chain, far ahead of this one.
    await db.chainCursor.create({
      data: {
        id: `31337:${cfg.routers[0]!.address.toLowerCase()}`,
        chainId: 31337,
        contract: cfg.routers[0]!.address.toLowerCase(),
        lastBlock: 427n,
      },
    });
    const tick = await indexer.tick();
    expect(lines).toContain('indexer.cursor_ahead_of_chain');
    expect(tick.results).toEqual(['settled']);
    expect(await status(p.id)).toBe('COMPLETED');
    expect(await cursor(cfg.routers[0]!.address)).toBe(6n); // rewound, then advanced to the safe block (9 - 3)
  });
});
