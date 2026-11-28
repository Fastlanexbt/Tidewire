import { createTestDb } from '@tidewire/db/testing';
import type { PrismaClient } from '@tidewire/db';
import { readCursor } from '@tidewire/core';
import { syncOnce } from '@tidewire/core/sync';
import type { SyncDeps } from '@tidewire/core/sync';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { createChainPort, createIndexerChain } from '../../src/chain';
import { createWorld, footprint, newPayout, report, sendPayout, waitFor } from './world';
import type { World } from './world';

/**
 * THE SERVERLESS SYNC, END TO END (docs/DEPLOY.md): a real Hardhat node mining every ~1 s, the real contracts, the real
 * indexer code and the TEST database, with NO live indexer and NO worker running. Payments are confirmed only because
 * `syncOnce` is called, the way the status route, the pinger and the daily cron call it in production.
 */

const CHAIN = 31337;
let db: PrismaClient;
let world: World;
let deps: SyncDeps;
const OPTS = { trigger: 'test', maxBlocks: 100_000, maxMs: 40_000, periodic: true } as const;

const statusOf = async (id: string) =>
  (await db.payment.findUniqueOrThrow({ where: { id } })).status;
const wipeLock = () => db.syncLock.deleteMany({ where: { id: String(CHAIN) } });

/** Calls `syncOnce` every ~700 ms until the payment reaches `status` (a payer's checkout page does exactly this). */
const syncUntil = (id: string, status: string, ms = 60_000) =>
  waitFor(
    `${id} to be ${status} by syncOnce alone`,
    async () => {
      await syncOnce(deps, OPTS);
      return (await statusOf(id)) === status ? true : null;
    },
    ms,
    700,
  );

beforeAll(async () => {
  db = createTestDb();
  world = await createWorld(inject('rpcUrl'), db);
  await wipeLock();
  deps = {
    db,
    chainId: CHAIN,
    routers: [{ address: world.router, startBlock: world.deployBlock }],
    chain: createIndexerChain(world.chain),
    chainPort: createChainPort(world.chain),
    confirmations: 3,
    maxRange: 2000,
  };
});
afterAll(async () => {
  await wipeLock();
  await db.$disconnect();
});

describe('a payment completes through syncOnce alone (no worker, no live indexer)', () => {
  it('reported payout: SETTLING from the browser hint, COMPLETED only after the sync reads the chain', async () => {
    const p = await newPayout(world, '10.00');
    const hash = await sendPayout(world, p.ref, p.amountUnits);
    await report(world, p.id, hash);
    expect(await statusOf(p.id)).toBe('SETTLING'); // the hint; nothing has read the chain yet

    await syncUntil(p.id, 'COMPLETED');
    const payment = await db.payment.findUniqueOrThrow({ where: { id: p.id } });
    expect(payment).toMatchObject({ txHash: hash });
    const events = await db.paymentEvent.findMany({
      where: { paymentId: p.id },
      orderBy: { createdAt: 'asc' },
    });
    expect(events.find((e) => e.toStatus === 'SETTLED_ON_CHAIN')?.source).toBe('INDEXER');
    const ledger = await db.ledgerTransaction.findMany({
      where: { paymentId: p.id },
      include: { entries: true },
    });
    expect(ledger).toHaveLength(1);
    const side = (s: 'DEBIT' | 'CREDIT') =>
      ledger[0]!.entries
        .filter((e) => e.side === s)
        .reduce((sum, e) => sum + BigInt(e.amountUnits.toString()), 0n);
    expect(side('DEBIT')).toBe(side('CREDIT'));
    const runs = await db.syncRun.findMany({ where: { chainId: CHAIN } });
    expect(runs.length).toBeGreaterThan(0);
    expect(runs.some((r) => r.eventsApplied > 0)).toBe(true);
  });

  it('the cursor never passes the head minus the confirmations (the confirmation rule is unchanged)', async () => {
    const result = await syncOnce(deps, OPTS);
    if (result.status === 'skipped') throw new Error('nothing else is syncing');
    expect(result.status).toBe('ok');
    expect(result.cursorBlock).not.toBeNull();
    expect(result.cursorBlock as bigint).toBeLessThanOrEqual((result.headBlock as bigint) - 3n);
  });
});

describe('concurrency, repetition and resuming', () => {
  it('two simultaneous calls: one does the work, one skips (a payment is applied exactly once)', async () => {
    const p = await newPayout(world, '3.00');
    await sendPayout(world, p.ref, p.amountUnits); // mined, never reported
    const [a, b] = await Promise.all([syncOnce(deps, OPTS), syncOnce(deps, OPTS)]);
    expect([a.status, b.status].sort()).toEqual(['ok', 'skipped']);
    await syncUntil(p.id, 'COMPLETED');
    const ledger = await db.ledgerTransaction.count({ where: { paymentId: p.id } });
    expect(ledger).toBe(1);
    const lock = await db.syncLock.findUniqueOrThrow({ where: { id: String(CHAIN) } });
    expect(lock.lockedUntil).toBeNull();
  });

  it('repeated calls change nothing once everything is applied', async () => {
    await syncOnce(deps, OPTS); // make sure the cursor is at the tip
    const before = await footprint(db, world.org.orgId);
    for (let i = 0; i < 3; i += 1) {
      const r = await syncOnce(deps, OPTS);
      expect(r.status === 'ok' || r.status === 'skipped').toBe(true);
    }
    expect(await footprint(db, world.org.orgId)).toEqual(before);
  });

  it('resumes by itself after the chain advanced while nobody called it', async () => {
    const cursorBefore = await readCursor(db, CHAIN, world.router);
    const p = await newPayout(world, '4.50');
    await sendPayout(world, p.ref, p.amountUnits); // the chain moves on; no sync runs
    await new Promise((r) => setTimeout(r, 5000)); // a few more blocks
    expect(await statusOf(p.id)).toBe('AWAITING_FUNDING'); // nothing read the chain meanwhile

    await syncUntil(p.id, 'COMPLETED');
    const cursorAfter = await readCursor(db, CHAIN, world.router);
    expect(cursorAfter as bigint).toBeGreaterThan(cursorBefore as bigint);
  });

  it('with no saved cursor it starts at the router deployment block and replays harmlessly', async () => {
    const before = await footprint(db, world.org.orgId);
    await db.chainCursor.deleteMany({ where: { chainId: CHAIN } });
    await wipeLock();
    const result = await syncOnce(deps, OPTS);
    expect(result.status).toBe('ok');
    expect((await readCursor(db, CHAIN, world.router)) as bigint).toBeGreaterThan(
      world.deployBlock,
    );
    expect(await footprint(db, world.org.orgId)).toEqual(before);
  });
});

describe('failure', () => {
  it('an unreachable node: the call reports a short error, releases the lock and the next call works', async () => {
    const broken: SyncDeps = {
      ...deps,
      chain: {
        ...deps.chain,
        getBlockNumber: async () => {
          throw new Error('connect ECONNREFUSED http://127.0.0.1:9 failed');
        },
      },
    };
    const failed = await syncOnce(broken, OPTS);
    expect(failed.status).toBe('error');
    if (failed.status === 'skipped') throw new Error('unreachable');
    expect(failed.error).not.toMatch(/https?:/);
    expect(
      (await db.syncLock.findUniqueOrThrow({ where: { id: String(CHAIN) } })).lockedUntil,
    ).toBeNull();
    expect((await syncOnce(deps, OPTS)).status).toBe('ok');
  });
});
