import type { PrismaClient } from '@tidewire/db';
import { decimalToBigInt } from '@tidewire/db';
import { createTestDb } from '@tidewire/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { expireDueIntents } from '../jobs/expire';
import { applyChainEvent } from '../payments/apply-event';
import type { PayoutConfig } from '../payments/payouts';
import type { BatchSettledEvent } from '../payments/types';
import {
  createOrgFixture,
  createVerifiedWallet,
  eventFor,
  makeCtx,
  randomAddress,
  randomTxHash,
} from '../testing';
import type { OrgFixture } from '../testing';
import { batchReportCsv } from './report';
import {
  batchTxParams,
  cancelBatch,
  createBatch,
  getBatch,
  listBatches,
  refreshBatchStatus,
  reportBatchTx,
  validateBatch,
} from './service';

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

interface Setup {
  org: OrgFixture;
  owner: ReturnType<typeof makeCtx>;
  viewer: ReturnType<typeof makeCtx>;
  sender: string;
}
async function setup(): Promise<Setup> {
  const org = await createOrgFixture(db, { members: { owner: 'OWNER', viewer: 'VIEWER' } });
  const sender = randomAddress();
  await createVerifiedWallet(db, org.orgId, sender, 31337);
  const user = (label: string, role: 'OWNER' | 'VIEWER') =>
    makeCtx(
      db,
      { kind: 'user', userId: org.userIds[label] as string, role, emailVerified: true },
      org.orgId,
    );
  return { org, owner: user('owner', 'OWNER'), viewer: user('viewer', 'VIEWER'), sender };
}

const rows = (n: number, wallets: string[] = []) =>
  Array.from({ length: n }, (_, i) => ({
    name: `Payee ${i + 1}`,
    email: `p${i + 1}@example.com`,
    wallet: wallets[i] ?? randomAddress(),
    amount: `${100 + i}.00`,
    reference: `Ref ${i + 1}`,
  }));
const body = (r: ReturnType<typeof rows>, name = 'March payroll') => ({
  name,
  fileName: 'march.csv',
  rows: r,
});

describe('createBatch', () => {
  it('creates the Batch, one AWAITING_FUNDING BATCH_PAYOUT line each, recipients for unknown wallets, exact totals', async () => {
    const s = await setup();
    const known = randomAddress();
    const existing = await db.recipient.create({
      data: {
        organizationId: s.org.orgId,
        chainId: 31337,
        type: 'BUSINESS',
        name: 'Existing Co',
        walletAddress: known,
      },
    });
    const input = rows(3, [known]);
    const created = await createBatch(s.owner.ctx, body(input), CONFIG);

    expect(created.batch).toMatchObject({
      status: 'AWAITING_FUNDING',
      rowCount: 3,
      validCount: 3,
      name: 'March payroll',
    });
    expect(created.batch.ref).toMatch(/^0x[0-9a-f]{64}$/);
    // 100 + 101 + 102 = 303.00; fee 0.25% per line: 0.25 + 0.2525 + 0.255 = 0.7575 → floors per line are exact here
    expect(decimalToBigInt(created.batch.totalUnits)).toBe(303_000_000n);
    expect(decimalToBigInt(created.batch.feeUnits)).toBe(757_500n);
    expect(created.tx.senderPaysUnits).toBe(303_757_500n);
    expect(created.tx.refs).toHaveLength(3);
    expect(new Set(created.tx.refs).size).toBe(3);

    const lines = await db.payment.findMany({
      where: { batchId: created.batch.id },
      orderBy: { id: 'asc' },
    });
    expect(lines).toHaveLength(3);
    for (const l of lines) {
      expect(l).toMatchObject({
        kind: 'BATCH_PAYOUT',
        direction: 'OUT',
        status: 'AWAITING_FUNDING',
        organizationId: s.org.orgId,
        payoutMethod: 'WALLET',
      });
    }
    expect(
      lines.find((l) => l.beneficiaryAddress.toLowerCase() === known.toLowerCase())?.recipientId,
    ).toBe(existing.id);
    expect(lines.map((l) => l.description)).toEqual(
      expect.arrayContaining(['Ref 1', 'Ref 2', 'Ref 3']),
    );

    // 2 unknown wallets → 2 new recipients, flagged; the existing one is untouched and not duplicated.
    const made = await db.recipient.findMany({
      where: { organizationId: s.org.orgId, createdFromBatch: true },
    });
    expect(made).toHaveLength(2);
    expect(await db.recipient.count({ where: { organizationId: s.org.orgId } })).toBe(3);
    // Each line has its own first PaymentEvent; one audit row for the whole batch.
    expect(
      await db.paymentEvent.count({ where: { paymentId: { in: lines.map((l) => l.id) } } }),
    ).toBe(3);
    expect(
      await db.auditLog.count({ where: { organizationId: s.org.orgId, action: 'batch.create' } }),
    ).toBe(1);
  });

  it('a stored batch rebuilds the very same call (a reload shows the same values)', async () => {
    const s = await setup();
    const created = await createBatch(s.owner.ctx, body(rows(4)), CONFIG);
    const stored = await getBatch(s.owner.ctx, created.batch.id);
    const again = batchTxParams(stored, stored.lines, CONFIG);
    expect(again.refs).toEqual(created.tx.refs);
    expect(again.recipients).toEqual(created.tx.recipients);
    expect(again.amounts).toEqual(created.tx.amounts);
    expect(again.senderPaysUnits).toBe(created.tx.senderPaysUnits);
  });

  it('refuses a batch with ANY invalid row, with the row named, and creates nothing', async () => {
    const s = await setup();
    const r = rows(3);
    r[1] = { ...(r[1] as (typeof r)[number]), wallet: '0x123' };
    await expect(createBatch(s.owner.ctx, body(r), CONFIG)).rejects.toThrow(
      /1 row cannot be paid \(row 3: /,
    );
    expect(await db.batch.count({ where: { organizationId: s.org.orgId } })).toBe(0);
    expect(await db.recipient.count({ where: { organizationId: s.org.orgId } })).toBe(0);
    expect(await db.payment.count({ where: { organizationId: s.org.orgId } })).toBe(0);
  });

  it('refuses paying yourself and a duplicate wallet; needs a linked wallet; a viewer cannot create', async () => {
    const s = await setup();
    const own = rows(2, [s.sender]);
    await expect(createBatch(s.owner.ctx, body(own), CONFIG)).rejects.toThrow(/your own wallets/);
    const dup = rows(2, [
      '0x70997970C51812dc3A010C7d01b50e0d17dc79C8',
      '0x70997970C51812dc3A010C7d01b50e0d17dc79C8',
    ]);
    await expect(createBatch(s.owner.ctx, body(dup), CONFIG)).rejects.toThrow(
      /already in an earlier row/,
    );
    await expect(createBatch(s.viewer.ctx, body(rows(1)), CONFIG)).rejects.toThrow(
      /permission|forbidden/i,
    );

    const lonely = await createOrgFixture(db);
    const ctx = makeCtx(
      db,
      { kind: 'user', userId: lonely.userIds.owner as string, role: 'OWNER', emailVerified: true },
      lonely.orgId,
    ).ctx;
    await expect(createBatch(ctx, body(rows(1)), CONFIG)).rejects.toThrow(/Connect a wallet/);
  });

  it('validateBatch reads the file against THIS organization’s recipients and wallets', async () => {
    const s = await setup();
    const known = randomAddress();
    await db.recipient.create({
      data: {
        organizationId: s.org.orgId,
        chainId: 31337,
        type: 'BUSINESS',
        name: 'Known',
        walletAddress: known,
        archivedAt: new Date(),
      },
    });
    const csv = `name,email,wallet,amount,reference\nA,,${known},5,\nB,,${s.sender},5,\nC,,${randomAddress()},5,`;
    const v = await validateBatch(s.owner.ctx, csv, 31337);
    expect(v.rows.map((r) => r.errors.map((e) => e.code))).toEqual([
      ['recipient_archived'],
      ['wallet_is_own_wallet'],
      [],
    ]);
    expect(v.validCount).toBe(1);
    // Nothing was stored by validating.
    expect(await db.batch.count({ where: { organizationId: s.org.orgId } })).toBe(0);
  });

  it('another organization cannot see or touch the batch', async () => {
    const a = await setup();
    const b = await setup();
    const created = await createBatch(a.owner.ctx, body(rows(2)), CONFIG);
    await expect(getBatch(b.owner.ctx, created.batch.id)).rejects.toThrow(/not found/i);
    await expect(reportBatchTx(b.owner.ctx, created.batch.id, randomTxHash())).rejects.toThrow(
      /not found/i,
    );
    await expect(cancelBatch(b.owner.ctx, created.batch.id)).rejects.toThrow(/not found/i);
    expect((await listBatches(b.owner.ctx, { limit: 10 })).data).toEqual([]);
    expect((await listBatches(a.owner.ctx, { limit: 10 })).data.map((x) => x.id)).toEqual([
      created.batch.id,
    ]);
  });
});

describe('report, cancel and the report file', () => {
  it('reportBatchTx moves EVERY line and the batch to SETTLING; the same hash again is harmless; another is a conflict', async () => {
    const s = await setup();
    const created = await createBatch(s.owner.ctx, body(rows(5)), CONFIG);
    const hash = randomTxHash();
    const batch = await reportBatchTx(s.owner.ctx, created.batch.id, hash);
    expect(batch).toMatchObject({ status: 'SETTLING', txHash: hash });
    const lines = await db.payment.findMany({ where: { batchId: created.batch.id } });
    expect(
      lines.every((l) => l.status === 'SETTLING' && l.txHash === hash && l.submittedAt !== null),
    ).toBe(true);
    const events = await db.paymentEvent.findMany({
      where: { paymentId: { in: lines.map((l) => l.id) }, toStatus: 'SETTLING' },
    });
    expect(events).toHaveLength(5);
    expect(events.every((e) => e.fromStatus === 'AWAITING_FUNDING' && e.source === 'USER')).toBe(
      true,
    );

    expect((await reportBatchTx(s.owner.ctx, created.batch.id, hash)).status).toBe('SETTLING');
    await expect(reportBatchTx(s.owner.ctx, created.batch.id, randomTxHash())).rejects.toThrow(
      /cannot be reported/,
    );
  });

  it('refuses a malformed Transaction ID and a viewer', async () => {
    const s = await setup();
    const created = await createBatch(s.owner.ctx, body(rows(2)), CONFIG);
    await expect(reportBatchTx(s.owner.ctx, created.batch.id, '0x12')).rejects.toThrow(
      /bad_tx_hash/,
    );
    await expect(reportBatchTx(s.viewer.ctx, created.batch.id, randomTxHash())).rejects.toThrow(
      /permission|forbidden/i,
    );
    expect((await getBatch(s.owner.ctx, created.batch.id)).status).toBe('AWAITING_FUNDING'); // the refusal changed nothing
  });

  it('cancelBatch cancels the lines with it, only before anything was signed', async () => {
    const s = await setup();
    const a = await createBatch(s.owner.ctx, body(rows(3)), CONFIG);
    expect((await cancelBatch(s.owner.ctx, a.batch.id)).status).toBe('CANCELLED');
    expect(
      (await db.payment.findMany({ where: { batchId: a.batch.id } })).every(
        (l) => l.status === 'CANCELLED',
      ),
    ).toBe(true);
    expect((await cancelBatch(s.owner.ctx, a.batch.id)).status).toBe('CANCELLED'); // again: the same answer

    const b = await createBatch(s.owner.ctx, body(rows(2)), CONFIG);
    await reportBatchTx(s.owner.ctx, b.batch.id, randomTxHash());
    await expect(cancelBatch(s.owner.ctx, b.batch.id)).rejects.toThrow(/not been signed/);
  });

  it('the report CSV has every line with its status and Transaction ID, and neutralizes formulas in names', async () => {
    const s = await setup();
    const r = rows(2);
    r[0] = {
      ...(r[0] as (typeof r)[number]),
      name: '=HYPERLINK("http://evil","x")',
      reference: '@SUM(1)',
    };
    const created = await createBatch(s.owner.ctx, body(r), CONFIG);
    const hash = randomTxHash();
    await reportBatchTx(s.owner.ctx, created.batch.id, hash);
    const csv = batchReportCsv(await getBatch(s.owner.ctx, created.batch.id));
    const lines = csv
      .replace(/^\uFEFF/, '')
      .trim()
      .split('\r\n');
    expect(lines[0]).toBe(
      'row,name,email,wallet,reference,amount,fee,status,transaction_id,completed_at',
    );
    expect(lines).toHaveLength(3);
    expect(lines[1]).toContain(`"'=HYPERLINK(""http://evil"",""x"")"`); // apostrophe prefix: shown as text
    expect(lines[1]).toContain(",'@SUM(1),");
    expect(lines[1]).toContain('100.00,0.25,Confirming on QIE,' + hash);
    expect(csv).not.toMatch(/(^|,)=HYPERLINK/m);
  });
});

describe('the indexer completes each line and the batch', () => {
  const settle = async (s: Setup, n: number) => {
    const created = await createBatch(s.owner.ctx, body(rows(n)), CONFIG);
    const hash = randomTxHash();
    await reportBatchTx(s.owner.ctx, created.batch.id, hash);
    const lines = await db.payment.findMany({
      where: { batchId: created.batch.id },
      orderBy: { id: 'asc' },
    });
    const indexer = makeCtx(db, { kind: 'indexer' }).ctx;
    const lineEvents = lines.map((l, i) =>
      eventFor(
        { ...l, amountUnits: l.quotedAmountUnits },
        {
          from: s.sender,
          txHash: hash,
          logIndex: i,
          fee: (decimalToBigInt(l.quotedAmountUnits) * 25n) / 10_000n,
        },
      ),
    );
    const batchEvent = (count: number): BatchSettledEvent => ({
      chainId: 31337,
      contract: CONFIG.router,
      eventName: 'BatchSettled',
      txHash: hash,
      logIndex: n,
      blockNumber: 100n,
      blockTime: new Date('2026-11-26T12:00:05.000Z'),
      ref: created.batch.ref,
      from: s.sender,
      token: CONFIG.token.address,
      amount: lineEvents.reduce((a, e) => a + e.amount, 0n),
      fee: lineEvents.reduce((a, e) => a + e.fee, 0n),
      count,
    });
    return { created, hash, lines, indexer, lineEvents, batchEvent };
  };

  it('each line from its own event, the batch from BatchSettled; ledger posted; a replay changes nothing', async () => {
    const s = await setup();
    const t = await settle(s, 4);
    for (const e of t.lineEvents)
      expect((await applyChainEvent(t.indexer, e)).kind).toBe('settled');
    // Lines are COMPLETED, the batch itself is not decided by the lines.
    expect((await getBatch(s.owner.ctx, t.created.batch.id)).status).toBe('SETTLING');

    const done = await applyChainEvent(t.indexer, t.batchEvent(4));
    expect(done).toMatchObject({ kind: 'batch_recorded', known: true, outcome: 'completed' });
    const batch = await getBatch(s.owner.ctx, t.created.batch.id);
    expect(batch).toMatchObject({ status: 'COMPLETED', txHash: t.hash });
    expect(batch.settledAt).not.toBeNull();
    expect(batch.lines.every((l) => l.status === 'COMPLETED' && l.txHash === t.hash)).toBe(true);
    expect(
      await db.ledgerTransaction.count({ where: { paymentId: { in: t.lines.map((l) => l.id) } } }),
    ).toBe(4);

    for (const e of t.lineEvents)
      expect((await applyChainEvent(t.indexer, e)).kind).toBe('already_applied');
    expect(
      await db.ledgerTransaction.count({ where: { paymentId: { in: t.lines.map((l) => l.id) } } }),
    ).toBe(4);
  });

  it('a BatchSettled whose count differs from the lines FAILS the batch (and says so)', async () => {
    const s = await setup();
    const t = await settle(s, 3);
    for (const e of t.lineEvents) await applyChainEvent(t.indexer, e);
    expect(await applyChainEvent(t.indexer, t.batchEvent(2))).toMatchObject({ outcome: 'failed' });
    expect((await getBatch(s.owner.ctx, t.created.batch.id)).status).toBe('FAILED');
  });

  it('the batch waits while a line is not completed (for example money from an unlinked wallet)', async () => {
    const s = await setup();
    const t = await settle(s, 3);
    const stranger = randomAddress();
    await applyChainEvent(t.indexer, t.lineEvents[0] as never);
    await applyChainEvent(t.indexer, t.lineEvents[1] as never);
    const bad = { ...(t.lineEvents[2] as never as (typeof t.lineEvents)[number]), from: stranger };
    expect((await applyChainEvent(t.indexer, bad)).kind).toBe('mismatch_seen');
    expect(await applyChainEvent(t.indexer, t.batchEvent(3))).toMatchObject({ outcome: 'waiting' });
    expect((await getBatch(s.owner.ctx, t.created.batch.id)).status).toBe('SETTLING');
  });

  it('an unknown batchRef is recorded and harmless', async () => {
    const s = await setup();
    const t = await settle(s, 2);
    const unknown = { ...t.batchEvent(2), ref: randomTxHash() };
    expect(await applyChainEvent(t.indexer, unknown)).toEqual({
      kind: 'batch_recorded',
      known: false,
    });
  });
});

describe('batch status follows its lines when they end without completing', () => {
  it('all lines expired → the batch is FAILED; some completed → left alone', async () => {
    const s = await setup();
    const created = await createBatch(s.owner.ctx, body(rows(3)), CONFIG);
    s.owner.clock.advance(25 * 3_600_000); // past the 24 h the lines wait for a signature
    const system = makeCtx(db, { kind: 'system' }, undefined, {
      clock: s.owner.clock,
      jobs: s.owner.jobs,
    }).ctx;
    const result = await expireDueIntents(system, { organizationId: s.org.orgId });
    expect(result.expired).toBe(3);
    expect((await getBatch(s.owner.ctx, created.batch.id)).status).toBe('FAILED');

    const other = await createBatch(s.owner.ctx, body(rows(2)), CONFIG);
    const [first] = await db.payment.findMany({ where: { batchId: other.batch.id } });
    await db.payment.update({ where: { id: first?.id as string }, data: { status: 'COMPLETED' } }); // test-only setup
    await db.payment.updateMany({
      where: { batchId: other.batch.id, id: { not: first?.id } },
      data: { status: 'FAILED' },
    }); // test-only setup
    expect(await refreshBatchStatus(db, other.batch.id)).toBe('unchanged');
  });
});
