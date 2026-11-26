import type { PrismaClient } from '@tidewire/db';
import { decimalToBigInt } from '@tidewire/db';
import { createTestDb } from '@tidewire/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createBatch, getBatch, reportBatchTx } from '../batches/service';
import {
  createOrgFixture,
  createVerifiedWallet,
  eventFor,
  makeCtx,
  randomAddress,
  randomTxHash,
} from '../testing';
import { applyBlockEvents } from './apply-block';
import type { ApplyBlockOptions } from './apply-block';
import { applyChainEvent } from './apply-event';
import type { PayoutConfig } from './payouts';
import type { BatchSettledEvent, RouterEvent, SettlementEvent } from './types';

/**
 * The bulk settlement of a batch's lines must be the SAME as settling them one at a time: the same rows, the same events,
 * the same ledger, the same replay safety, and anything that is not a clean match must take the ordinary path.
 */

const CONFIG: PayoutConfig = {
  chainId: 31337,
  router: '0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512',
  token: { address: '0x5FbDB2315678afecb367f032d93F642f64180aa3', symbol: 'mQUSDC', decimals: 6 },
  payoutFeeBps: 25,
  collectionFeeBps: 50,
};
let db: PrismaClient;
beforeAll(() => {
  db = createTestDb();
});
afterAll(async () => {
  await db.$disconnect();
});

async function newBatch(n: number) {
  const org = await createOrgFixture(db);
  const sender = randomAddress();
  await createVerifiedWallet(db, org.orgId, sender, 31337);
  const owner = makeCtx(
    db,
    { kind: 'user', userId: org.userIds.owner as string, role: 'OWNER', emailVerified: true },
    org.orgId,
  );
  const created = await createBatch(
    owner.ctx,
    {
      name: 'b',
      fileName: 'b.csv',
      rows: Array.from({ length: n }, (_, i) => ({
        name: `P${i}`,
        wallet: randomAddress(),
        amount: `${100 + i}.37`,
      })),
    },
    CONFIG,
  );
  const hash = randomTxHash();
  await reportBatchTx(owner.ctx, created.batch.id, hash);
  const lines = await db.payment.findMany({
    where: { batchId: created.batch.id },
    orderBy: { id: 'asc' },
  });
  const events: SettlementEvent[] = lines.map((l, i) => ({
    ...eventFor(
      { ...l, amountUnits: l.quotedAmountUnits },
      {
        from: sender,
        txHash: hash,
        logIndex: i,
        fee: (decimalToBigInt(l.quotedAmountUnits) * 25n) / 10_000n,
        blockNumber: 77n,
      },
    ),
    batchRef: created.batch.ref,
  }));
  const batchEvent: BatchSettledEvent = {
    chainId: 31337,
    contract: CONFIG.router,
    eventName: 'BatchSettled',
    txHash: hash,
    logIndex: n,
    blockNumber: 77n,
    blockTime: new Date('2026-11-26T12:00:05.000Z'),
    ref: created.batch.ref,
    from: sender,
    token: CONFIG.token.address,
    amount: events.reduce((a, e) => a + e.amount, 0n),
    fee: events.reduce((a, e) => a + e.fee, 0n),
    count: n,
  };
  const indexer = makeCtx(db, { kind: 'indexer' }).ctx;
  return { org, owner, created, lines, events, batchEvent, indexer, sender, hash };
}
type World = Awaited<ReturnType<typeof newBatch>>;

const apply = (w: World, list: RouterEvent[], options?: ApplyBlockOptions) =>
  applyBlockEvents(w.indexer, list, options);

/** Everything observable about a batch after settlement, without ids and timestamps. */
async function snapshot(w: World) {
  const lines = await db.payment.findMany({
    where: { batchId: w.created.batch.id },
    orderBy: { logIndex: 'asc' },
  });
  const out = [];
  for (const l of lines) {
    const events = await db.paymentEvent.findMany({
      where: { paymentId: l.id },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    const tx = await db.ledgerTransaction.findMany({
      where: { paymentId: l.id },
      include: { entries: { include: { account: true } } },
    });
    out.push({
      payment: {
        status: l.status,
        amount: l.amountUnits.toString(),
        fee: l.feeUnits.toString(),
        net: l.netUnits.toString(),
        payer: l.payerAddress,
        txHash: l.txHash,
        logIndex: l.logIndex,
        block: l.blockNumber?.toString(),
        settledAt: l.settledAt?.toISOString(),
        completed: l.completedAt !== null,
      },
      events: events.map((e) => [e.fromStatus, e.toStatus, e.source]),
      ledger: tx.map((t) => ({
        key: t.idempotencyKey.replace(l.id, '<id>'),
        description: t.description,
        entries: t.entries
          .map((e) => `${e.account.code}|${e.side}|${e.amountUnits.toString()}`)
          .sort(),
      })),
    });
  }
  const batch = await db.batch.findUniqueOrThrow({ where: { id: w.created.batch.id } });
  return {
    lines: out,
    batch: { status: batch.status, txHash: batch.txHash, settled: batch.settledAt !== null },
    chainEvents: await db.chainEvent.count({ where: { txHash: w.hash } }),
  };
}

describe('bulk settlement of a batch equals settling the lines one at a time', () => {
  it(
    'same payments, events, ledger and batch; every line COMPLETED',
    { timeout: 300_000 },
    async () => {
      const bulk = await newBatch(6);
      const slow = await newBatch(6);
      const rb = await apply(bulk, [...bulk.events, bulk.batchEvent]);
      for (const e of [...slow.events, slow.batchEvent]) await applyChainEvent(slow.indexer, e);
      expect(rb.slice(0, 6).every((r) => r.kind === 'settled')).toBe(true);
      expect(rb[6]).toMatchObject({ kind: 'batch_recorded', outcome: 'completed' });

      const a = await snapshot(bulk);
      const b = await snapshot(slow);
      // the two batches differ only in their random ids/addresses: normalize what is not comparable
      const strip = (s: typeof a) => ({
        ...s,
        lines: s.lines.map((l) => ({
          ...l,
          payment: { ...l.payment, payer: '<sender>', txHash: '<tx>' },
        })),
        batch: { ...s.batch, txHash: '<tx>' },
      });
      expect(strip(a)).toEqual(strip(b));
      expect(a.lines.every((l) => l.payment.status === 'COMPLETED' && l.payment.completed)).toBe(
        true,
      );
      expect(a.lines[0]?.events).toEqual([
        [null, 'AWAITING_FUNDING', 'USER'],
        ['AWAITING_FUNDING', 'SETTLING', 'USER'],
        ['SETTLING', 'SETTLED_ON_CHAIN', 'INDEXER'],
        ['SETTLED_ON_CHAIN', 'COMPLETED', 'SYSTEM'],
      ]);
      expect(a.chainEvents).toBe(7); // 6 lines + BatchSettled
      // The on-chain fee is the truth: 0.25% of 100.37 = 0.250925 → floor 250925 units
      expect(a.lines[0]?.payment).toMatchObject({
        amount: '100370000',
        fee: '250925',
        net: '100620925',
      });
    },
  );

  it('a replay of the whole block changes nothing (every line already applied, in bulk)', async () => {
    const w = await newBatch(6);
    await apply(w, [...w.events, w.batchEvent]);
    const before = await snapshot(w);
    const ledgerBefore = await db.ledgerTransaction.count({
      where: { paymentId: { in: w.lines.map((l) => l.id) } },
    });
    const again = await apply(w, [...w.events, w.batchEvent]);
    expect(again.slice(0, 6).every((r) => r.kind === 'already_applied')).toBe(true);
    expect(await snapshot(w)).toEqual(before);
    expect(
      await db.ledgerTransaction.count({ where: { paymentId: { in: w.lines.map((l) => l.id) } } }),
    ).toBe(ledgerBefore);
    expect(ledgerBefore).toBe(6);
  });

  it('lines already settled one at a time and the rest in bulk end identical to all-in-bulk', async () => {
    const w = await newBatch(7);
    await applyChainEvent(w.indexer, w.events[0] as SettlementEvent);
    await applyChainEvent(w.indexer, w.events[1] as SettlementEvent);
    const r = await apply(w, [...w.events, w.batchEvent]);
    expect(r.slice(0, 2).map((x) => x.kind)).toEqual(['already_applied', 'already_applied']);
    expect(r.slice(2, 7).every((x) => x.kind === 'settled')).toBe(true);
    const s = await snapshot(w);
    expect(s.batch.status).toBe('COMPLETED');
    expect(s.lines.every((l) => l.payment.status === 'COMPLETED' && l.ledger.length === 1)).toBe(
      true,
    );
  });

  it('a line from an unlinked wallet takes the ordinary path (mismatch_seen), the others complete, the batch waits', async () => {
    const w = await newBatch(5);
    const list = w.events.map((e, i) => (i === 2 ? { ...e, from: randomAddress() } : e));
    const r = await apply(w, [...list, w.batchEvent]);
    expect(r.map((x) => x.kind)).toEqual([
      'settled',
      'settled',
      'mismatch_seen',
      'settled',
      'settled',
      'batch_recorded',
    ]);
    expect(r[5]).toMatchObject({ outcome: 'waiting' });
    const lines = await db.payment.findMany({
      where: { batchId: w.created.batch.id },
      orderBy: { id: 'asc' },
    });
    expect(lines.map((l) => l.status)).toEqual([
      'COMPLETED',
      'COMPLETED',
      'SETTLING',
      'COMPLETED',
      'COMPLETED',
    ]);
    expect(await db.unmatchedIncoming.count({ where: { paymentId: lines[2]?.id } })).toBe(0); // OUT: not the merchant's money
    // the right payment for that line can still settle later
    expect((await applyChainEvent(w.indexer, w.events[2] as SettlementEvent)).kind).toBe('settled');
  });

  it('a wrong amount, an unknown ref and a repeated ref in the block are handled one at a time, never in bulk', async () => {
    const w = await newBatch(6);
    const list: SettlementEvent[] = [...w.events];
    list[1] = { ...(list[1] as SettlementEvent), amount: (list[1] as SettlementEvent).amount + 1n }; // wrong amount
    list[3] = { ...(list[3] as SettlementEvent), ref: randomTxHash() }; // unknown ref
    const dup = { ...(w.events[4] as SettlementEvent), logIndex: 40, amount: 1n, fee: 0n }; // same ref again, different amount
    const r = await apply(w, [...list, dup, w.batchEvent]);
    expect(r.map((x) => x.kind)).toEqual([
      'settled',
      'mismatch_seen',
      'settled',
      'unknown_ref',
      'settled',
      'settled',
      'ignored',
      'batch_recorded',
    ]);
    expect(r[7]).toMatchObject({ outcome: 'waiting' });
  });

  it('fewer than three lines, or the switch turned off, use the ordinary path and give the same result', async () => {
    const small = await newBatch(2);
    const r1 = await apply(small, [...small.events, small.batchEvent]);
    expect(r1.map((x) => x.kind)).toEqual(['settled', 'settled', 'batch_recorded']);
    const off = await newBatch(5);
    const r2 = await apply(off, [...off.events, off.batchEvent], { bulkBatchLines: false });
    expect(r2.slice(0, 5).every((x) => x.kind === 'settled')).toBe(true);
    expect((await getBatch(off.owner.ctx, off.created.batch.id)).status).toBe('COMPLETED');
  });

  it('an event stored but never applied (a crash between the two) is still applied, once', async () => {
    const w = await newBatch(4);
    await db.chainEvent.create({
      data: {
        chainId: 31337,
        txHash: w.hash,
        logIndex: 0,
        contract: CONFIG.router,
        eventName: 'PayoutSettled',
        blockNumber: 77n,
        blockTime: new Date(),
        ref: (w.events[0] as SettlementEvent).ref,
        args: {},
      },
    });
    const r = await apply(w, [...w.events, w.batchEvent]);
    expect(r.slice(0, 4).every((x) => x.kind === 'settled')).toBe(true);
    expect(
      await db.ledgerTransaction.count({ where: { paymentId: { in: w.lines.map((l) => l.id) } } }),
    ).toBe(4);
    expect(await db.chainEvent.count({ where: { txHash: w.hash } })).toBe(5);
  });
});
