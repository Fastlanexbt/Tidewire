import { createTestDb } from '@tidewire/db/testing';
import type { PrismaClient } from '@tidewire/db';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { ChainPort, Clock } from '../context';
import { cursorId, readCursor } from '../indexer/cursor';
import { writeIndexerHealth } from '../indexer/health';
import type { IndexerChain } from './indexer';
import { acquireSyncLease, releaseSyncLease } from './lock';
import { syncOnce } from './run';
import type { SyncDeps } from './run';
import { KEEP_SYNC_RUNS, recordSyncRun } from './runs';
import {
  isStale,
  readSyncStatus,
  STALE_AFTER_MS,
  STALE_LAG_BLOCKS,
  syncIsOlderThan,
} from './status';

/**
 * The serverless sync's moving parts on the TEST database, with a fake chain: the lease (one winner, expiry, spacing), the
 * run log, the staleness rules and `syncOnce` itself (resume, idempotence, errors, the lock released on failure). The real
 * chain, real events and real payments are in apps/worker/test/e2e-chain/sync.test.ts. Its own chain id keeps every row
 * of these tests apart from any other test's.
 */

const CHAIN = 424242;
const ROUTER = `0x${'11'.repeat(20)}`;

let db: PrismaClient;
beforeAll(() => {
  db = createTestDb();
});
afterAll(async () => {
  await wipe();
  await db.$disconnect();
});
const wipe = async () => {
  await db.syncLock.deleteMany({ where: { id: String(CHAIN) } });
  await db.syncRun.deleteMany({ where: { chainId: CHAIN } });
  await db.indexerHealth.deleteMany({ where: { id: String(CHAIN) } });
  await db.chainCursor.deleteMany({ where: { chainId: CHAIN } });
};
beforeEach(wipe);

class TestClock implements Clock {
  // Relative to the real clock, never a fixed date: some tests mix this clock with the real one, and a fixed date in
  // the past would make a "later" call look like it came earlier.
  constructor(private t = Date.now()) {}
  now() {
    return new Date(this.t);
  }
  advance(ms: number) {
    this.t += ms;
  }
}

function fakeChain(state: { head: bigint; fail?: boolean }): {
  chain: IndexerChain;
  chainPort: ChainPort;
} {
  return {
    chain: {
      getBlockNumber: async () => {
        if (state.fail)
          throw new Error('connect ECONNREFUSED https://rpc.example.test:8545 failed');
        return state.head;
      },
      getRouterLogs: async () => [],
      getBlockTime: async () => new Date(0),
    },
    chainPort: { getBlockNumber: async () => state.head, getTransactionReceipt: async () => null },
  };
}

const depsFor = (
  state: { head: bigint; fail?: boolean },
  over: Partial<SyncDeps> = {},
): SyncDeps => ({
  db,
  chainId: CHAIN,
  routers: [{ address: ROUTER, startBlock: 10n }],
  confirmations: 3,
  maxRange: 2000,
  ...fakeChain(state),
  ...over,
});
const OPTS = { trigger: 'test', maxBlocks: 10_000, maxMs: 20_000, periodic: false } as const;

describe('the sync lease', () => {
  it('lets exactly one of several simultaneous callers in', async () => {
    const now = new Date();
    const results = await Promise.all(
      Array.from({ length: 6 }, () =>
        acquireSyncLease(db, { chainId: CHAIN, now, leaseMs: 60_000 }),
      ),
    );
    expect(results.filter((r) => r.acquired)).toHaveLength(1);
    expect(
      results.filter((r) => !r.acquired).every((r) => !r.acquired && r.reason === 'locked'),
    ).toBe(true);
  });

  it('refuses while held, lets go on release, and a crashed holder simply expires', async () => {
    const clock = new TestClock();
    const first = await acquireSyncLease(db, { chainId: CHAIN, now: clock.now(), leaseMs: 60_000 });
    expect(first.acquired).toBe(true);
    clock.advance(10_000);
    expect(
      await acquireSyncLease(db, { chainId: CHAIN, now: clock.now(), leaseMs: 60_000 }),
    ).toEqual({
      acquired: false,
      reason: 'locked',
    });
    if (!first.acquired) throw new Error('unreachable');
    await releaseSyncLease(db, { chainId: CHAIN, token: first.token, now: clock.now(), ok: true });
    const second = await acquireSyncLease(db, { chainId: CHAIN, now: clock.now(), leaseMs: 5_000 });
    expect(second.acquired).toBe(true);
    // The holder "crashes" (never releases): after the lease the next caller takes over.
    clock.advance(6_000);
    expect(
      (await acquireSyncLease(db, { chainId: CHAIN, now: clock.now(), leaseMs: 5_000 })).acquired,
    ).toBe(true);
  });

  it('only the holder can release: a stale token changes nothing', async () => {
    const now = new Date();
    const lease = await acquireSyncLease(db, { chainId: CHAIN, now, leaseMs: 60_000 });
    expect(lease.acquired).toBe(true);
    await releaseSyncLease(db, { chainId: CHAIN, token: 'not-the-token', now, ok: true });
    expect((await acquireSyncLease(db, { chainId: CHAIN, now, leaseMs: 60_000 })).acquired).toBe(
      false,
    );
  });

  it('spaces syncs out: a second one inside the minimum interval is "too_soon", then allowed', async () => {
    const clock = new TestClock();
    const a = await acquireSyncLease(db, {
      chainId: CHAIN,
      now: clock.now(),
      leaseMs: 60_000,
      minIntervalMs: 3000,
    });
    if (!a.acquired) throw new Error('first lease must be granted');
    await releaseSyncLease(db, { chainId: CHAIN, token: a.token, now: clock.now(), ok: true });
    clock.advance(1000);
    expect(
      await acquireSyncLease(db, {
        chainId: CHAIN,
        now: clock.now(),
        leaseMs: 60_000,
        minIntervalMs: 3000,
      }),
    ).toEqual({ acquired: false, reason: 'too_soon' });
    clock.advance(2500);
    expect(
      (
        await acquireSyncLease(db, {
          chainId: CHAIN,
          now: clock.now(),
          leaseMs: 60_000,
          minIntervalMs: 3000,
        })
      ).acquired,
    ).toBe(true);
  });
});

describe('the run log', () => {
  it('keeps only the newest rows', async () => {
    const base = Date.UTC(2026, 0, 1);
    await db.syncRun.createMany({
      data: Array.from({ length: KEEP_SYNC_RUNS + 5 }, (_, i) => ({
        chainId: CHAIN,
        trigger: 'test',
        startedAt: new Date(base + i * 1000),
        durationMs: 1,
        ok: true,
      })),
    });
    await recordSyncRun(db, {
      chainId: CHAIN,
      trigger: 'test',
      startedAt: new Date(base + (KEEP_SYNC_RUNS + 10) * 1000),
      durationMs: 5,
      ok: true,
      blocksProcessed: 0n,
      eventsApplied: 0,
      headBlock: null,
      cursorBlock: null,
      periodic: null,
      error: null,
    });
    const rows = await db.syncRun.findMany({
      where: { chainId: CHAIN },
      orderBy: { startedAt: 'asc' },
    });
    expect(rows).toHaveLength(KEEP_SYNC_RUNS);
    // The oldest were dropped, the newest kept.
    expect(rows[0]?.startedAt.getTime()).toBeGreaterThan(base + 5 * 1000);
    expect(rows.at(-1)?.durationMs).toBe(5);
  }, 120_000);
});

describe('staleness', () => {
  it('is stale with no sync, after the age limit, or with a huge lag; fresh otherwise', () => {
    expect(isStale({ ageMs: null, lag: null })).toBe(true);
    expect(isStale({ ageMs: 1000, lag: 5n })).toBe(false);
    expect(isStale({ ageMs: STALE_AFTER_MS + 1, lag: 5n })).toBe(true);
    expect(isStale({ ageMs: 1000, lag: STALE_LAG_BLOCKS + 1n })).toBe(true);
  });

  it('syncIsOlderThan: never synced and old are true; fresh and running right now are false', async () => {
    const clock = new TestClock();
    expect(await syncIsOlderThan(db, CHAIN, clock.now(), 60_000)).toBe(true);
    await db.syncLock.create({ data: { id: String(CHAIN), lastOkAt: clock.now() } });
    expect(await syncIsOlderThan(db, CHAIN, clock.now(), 60_000)).toBe(false);
    clock.advance(61_000);
    expect(await syncIsOlderThan(db, CHAIN, clock.now(), 60_000)).toBe(true);
    await db.syncLock.update({
      where: { id: String(CHAIN) },
      data: { lockedUntil: new Date(clock.now().getTime() + 30_000) },
    });
    expect(await syncIsOlderThan(db, CHAIN, clock.now(), 60_000)).toBe(false);
  });
});

describe('syncOnce', () => {
  it('starts at the router deployment block, stops at head minus the confirmations, and records the run', async () => {
    const state = { head: 100n };
    const result = await syncOnce(depsFor(state), OPTS);
    expect(result).toMatchObject({
      status: 'ok',
      headBlock: 100n,
      cursorBlock: 97n,
      behind: false,
    });
    expect(await readCursor(db, CHAIN, ROUTER)).toBe(97n);
    const status = await readSyncStatus(db, CHAIN, new Date());
    expect(status).toMatchObject({ cursorBlock: '97', headBlock: '100', stale: false });
    expect(status.lastRun).toMatchObject({ trigger: 'test', ok: true });
    expect(await db.syncRun.count({ where: { chainId: CHAIN } })).toBe(1);
  });

  it('resumes after hours without a call: the chain moved on, the cursor is the only state', async () => {
    const state = { head: 100n };
    await syncOnce(depsFor(state), OPTS);
    state.head = 5_000n; // "hours later"
    const clock = new TestClock(Date.now() + 3 * 3_600_000); // "hours later", by the clock the second call uses
    const result = await syncOnce(depsFor(state, { clock }), { ...OPTS, minIntervalMs: 0 });
    expect(result).toMatchObject({ status: 'ok', cursorBlock: 4_997n, behind: false });
    if (result.status === 'skipped') throw new Error('unreachable');
    expect(result.blocksProcessed).toBe(4_997n - 97n);
  });

  it('stops after maxBlocks and says it is still behind; the next call carries on', async () => {
    const state = { head: 3_000n };
    const first = await syncOnce(depsFor(state), { ...OPTS, maxBlocks: 100 });
    if (first.status === 'skipped') throw new Error('unreachable');
    expect(first.behind).toBe(true);
    expect(first.blocksProcessed).toBeGreaterThanOrEqual(100n);
    expect(first.blocksProcessed).toBeLessThan(3_000n);
    const second = await syncOnce(depsFor(state), { ...OPTS, maxBlocks: 100_000 });
    expect(second).toMatchObject({ status: 'ok', cursorBlock: 2_997n, behind: false });
  });

  it('gives up on a step that never answers: lease released, a failed run recorded that names the step', async () => {
    const state = { head: 100n };
    const hung = fakeChain(state);
    hung.chain.getBlockNumber = () => new Promise<bigint>(() => undefined); // an RPC that never replies
    const started = Date.now();
    // A frozen clock keeps the budget from running out while the (slow, hosted) test database takes the lease; the
    // watchdog's own timer is real time.
    const clock = new TestClock();
    const result = await syncOnce(depsFor(state, { ...hung, clock }), { ...OPTS, maxMs: 300 });
    expect(Date.now() - started).toBeLessThan(30_000); // about 3 s of watchdog plus database round trips, not forever
    expect(result).toMatchObject({ status: 'error' });
    if (result.status === 'skipped') throw new Error('unreachable');
    expect(result.error).toContain('step_timeout:index');
    const lock = await db.syncLock.findUniqueOrThrow({ where: { id: String(CHAIN) } });
    expect(lock.lockedUntil).toBeNull();
    expect(await db.syncRun.count({ where: { chainId: CHAIN, ok: false } })).toBe(1);
    // and the next sync works at once
    const next = await syncOnce(depsFor(state), { ...OPTS, minIntervalMs: 0 });
    expect(next).toMatchObject({ status: 'ok', cursorBlock: 97n });
  }, 90_000);

  it('is idempotent: calling again with nothing new changes nothing and does no work', async () => {
    const state = { head: 200n };
    await syncOnce(depsFor(state), OPTS);
    const again = await syncOnce(depsFor(state), OPTS);
    expect(again).toMatchObject({ status: 'ok', cursorBlock: 197n, eventsApplied: 0 });
    if (again.status === 'skipped') throw new Error('unreachable');
    expect(again.blocksProcessed).toBe(0n);
    expect(await readCursor(db, CHAIN, ROUTER)).toBe(197n);
  });

  it('two simultaneous calls: one does the work, the other skips', async () => {
    const state = { head: 300n };
    const slow = fakeChain(state);
    const originalHead = slow.chain.getBlockNumber;
    slow.chain.getBlockNumber = async () => {
      await new Promise((r) => setTimeout(r, 1500)); // keeps the winner busy while the loser asks
      return originalHead();
    };
    const [a, b] = await Promise.all([
      syncOnce(depsFor(state, slow), OPTS),
      syncOnce(depsFor(state, slow), OPTS),
    ]);
    const statuses = [a.status, b.status].sort();
    expect(statuses).toEqual(['ok', 'skipped']);
    const skipped = [a, b].find((r) => r.status === 'skipped');
    expect(skipped).toMatchObject({ reason: 'locked' });
    expect(await readCursor(db, CHAIN, ROUTER)).toBe(297n);
    expect(await db.syncRun.count({ where: { chainId: CHAIN } })).toBe(1); // a skipped call writes nothing
  });

  it('a spacing interval turns a too-eager second call into a skip, with no RPC read', async () => {
    const state = { head: 300n };
    let reads = 0;
    const counted = fakeChain(state);
    const original = counted.chain.getBlockNumber;
    counted.chain.getBlockNumber = async () => {
      reads += 1;
      return original();
    };
    await syncOnce(depsFor(state, counted), { ...OPTS, minIntervalMs: 60_000 });
    const readsAfterFirst = reads;
    const second = await syncOnce(depsFor(state, counted), { ...OPTS, minIntervalMs: 60_000 });
    expect(second).toEqual({ status: 'skipped', reason: 'too_soon' });
    expect(reads).toBe(readsAfterFirst);
  });

  it('on an RPC failure: retries, releases the lock, records a short error without a URL, keeps the cursor', async () => {
    const state: { head: bigint; fail?: boolean } = { head: 100n };
    await syncOnce(depsFor(state), OPTS); // a good run first, so there is a cursor and a health row
    const okAt = (await db.syncLock.findUniqueOrThrow({ where: { id: String(CHAIN) } })).lastOkAt;
    state.fail = true;
    state.head = 500n;
    const failed = await syncOnce(depsFor(state), OPTS);
    expect(failed.status).toBe('error');
    if (failed.status === 'skipped') throw new Error('unreachable');
    expect(failed.error).toContain('<url>');
    expect(failed.error).not.toMatch(/https?:/);

    const lock = await db.syncLock.findUniqueOrThrow({ where: { id: String(CHAIN) } });
    expect(lock.lockedUntil).toBeNull(); // released
    expect(lock.lastOkAt?.getTime()).toBe(okAt?.getTime()); // a failure is not a success
    expect(await readCursor(db, CHAIN, ROUTER)).toBe(97n);
    const health = await db.indexerHealth.findUniqueOrThrow({ where: { id: String(CHAIN) } });
    expect(health.lastError).toContain('<url>');
    expect(health.lastBlock).toBe(97n); // the last good numbers stay

    // The very next call works: nothing was left locked or half-done.
    state.fail = false;
    const recovered = await syncOnce(depsFor(state), OPTS);
    expect(recovered).toMatchObject({ status: 'ok', cursorBlock: 497n });
    expect(
      (await db.indexerHealth.findUniqueOrThrow({ where: { id: String(CHAIN) } })).lastError,
    ).toBeNull();
    const runs = await db.syncRun.findMany({
      where: { chainId: CHAIN },
      orderBy: { startedAt: 'asc' },
    });
    expect(runs.map((r) => r.ok)).toEqual([true, false, true]);
  });

  it('a cursor ahead of the chain (a reset local node) starts again from the router block', async () => {
    await writeIndexerHealth(db, { chainId: CHAIN, lastBlock: 50n, head: 60n, now: new Date() });
    await db.chainCursor.create({
      data: { id: cursorId(CHAIN, ROUTER), chainId: CHAIN, contract: ROUTER, lastBlock: 9_999n },
    });
    const result = await syncOnce(depsFor({ head: 40n }), OPTS);
    expect(result).toMatchObject({ status: 'ok', cursorBlock: 37n });
  });
});
