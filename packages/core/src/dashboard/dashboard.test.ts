import type { InvoiceStatus, PaymentStatus, PrismaClient } from '@tidewire/db';
import { bigIntToDecimal } from '@tidewire/db';
import { createTestDb, uid } from '@tidewire/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { listPayments } from '../payments/payouts';
import { parseAmount } from '../money';
import {
  createOrgFixture,
  createVerifiedWallet,
  makeCtx,
  randomAddress,
  randomTxHash,
} from '../testing';
import { dashboardSummary, rangeStart } from './service';

/**
 * The Overview numbers against figures computed BY HAND from the fixture below (the expected values are literals, not
 * recomputed with the code under test). "Now" is the FakeClock default, 2026-11-24 12:00 UTC.
 */

let db: PrismaClient;
beforeAll(() => {
  db = createTestDb();
});
afterAll(async () => {
  await db.$disconnect();
});

const usd = (text: string) => parseAmount(text);
const at = (iso: string) => new Date(`${iso}Z`);

async function put(
  orgId: string,
  p: {
    direction: 'IN' | 'OUT';
    status: PaymentStatus;
    amount: string;
    fee?: string;
    created: string;
    completed?: string;
    kind?: 'INVOICE' | 'PAYMENT_LINK' | 'PAYOUT' | 'BATCH_PAYOUT';
    description?: string;
    txHash?: string;
  },
) {
  const amount = usd(p.amount);
  const fee = usd(p.fee ?? '0');
  return db.payment.create({
    data: {
      organizationId: orgId,
      direction: p.direction,
      kind: p.kind ?? (p.direction === 'IN' ? 'INVOICE' : 'PAYOUT'),
      status: p.status,
      ref: randomTxHash(),
      chainId: 31337,
      tokenAddress: '0x5FbDB2315678afecb367f032d93F642f64180aa3',
      tokenSymbol: 'mQUSDC',
      tokenDecimals: 6,
      quotedAmountUnits: bigIntToDecimal(amount),
      amountUnits: bigIntToDecimal(amount),
      feeUnits: bigIntToDecimal(fee),
      netUnits: bigIntToDecimal(p.direction === 'IN' ? amount - fee : amount + fee),
      feeBpsQuoted: 50,
      beneficiaryAddress: randomAddress(),
      description: p.description,
      txHash: p.txHash,
      createdAt: at(p.created),
      completedAt: p.completed ? at(p.completed) : null,
    },
  });
}

async function invoice(
  orgId: string,
  status: InvoiceStatus,
  total: string,
  paid: string,
  due: string,
) {
  const customer = await db.customer.create({
    data: { organizationId: orgId, name: `Cust ${uid('c')}` },
  });
  return db.invoice.create({
    data: {
      organizationId: orgId,
      customerId: customer.id,
      publicId: uid('pub'),
      number: uid('INV'),
      status,
      issueDate: at('2026-11-01T00:00:00'),
      dueDate: at(`${due}T00:00:00`),
      subtotalUnits: bigIntToDecimal(usd(total)),
      totalUnits: bigIntToDecimal(usd(total)),
      paidUnits: bigIntToDecimal(usd(paid)),
      createdById: 'test',
    },
  });
}

async function seeded() {
  const org = await createOrgFixture(db, { members: { owner: 'OWNER', viewer: 'VIEWER' } });
  const o = org.orgId;
  // completed, in the 30-day range (26 Oct – 24 Nov)
  await put(o, {
    direction: 'IN',
    status: 'COMPLETED',
    amount: '1000.00',
    fee: '5.00',
    created: '2026-11-24T09:00:00',
    completed: '2026-11-24T10:00:00',
  });
  await put(o, {
    direction: 'IN',
    status: 'COMPLETED',
    amount: '250.50',
    fee: '1.25',
    created: '2026-11-20T08:00:00',
    completed: '2026-11-20T08:05:00',
    kind: 'PAYMENT_LINK',
  });
  await put(o, {
    direction: 'IN',
    status: 'COMPLETED',
    amount: '75.00',
    fee: '0.37',
    created: '2026-11-20T15:00:00',
    completed: '2026-11-20T15:01:00',
  });
  await put(o, {
    direction: 'OUT',
    status: 'COMPLETED',
    amount: '400.00',
    fee: '1.00',
    created: '2026-11-24T11:00:00',
    completed: '2026-11-24T11:02:00',
  });
  await put(o, {
    direction: 'OUT',
    status: 'COMPLETED',
    amount: '60.25',
    fee: '0.15',
    created: '2026-11-01T11:00:00',
    completed: '2026-11-01T11:02:00',
    kind: 'BATCH_PAYOUT',
  });
  // completed just BEFORE the range: counted nowhere
  await put(o, {
    direction: 'IN',
    status: 'COMPLETED',
    amount: '999.00',
    fee: '4.99',
    created: '2026-10-25T23:00:00',
    completed: '2026-10-25T23:59:59',
  });
  // created in the range, not completed
  await put(o, {
    direction: 'OUT',
    status: 'SETTLING',
    amount: '10.00',
    created: '2026-11-23T10:00:00',
  }); // pending
  await put(o, {
    direction: 'OUT',
    status: 'AWAITING_FUNDING',
    amount: '11.00',
    created: '2026-11-23T11:00:00',
  }); // pending (not signed yet)
  await put(o, {
    direction: 'IN',
    status: 'SETTLING',
    amount: '12.00',
    created: '2026-11-23T12:00:00',
  }); // pending
  await put(o, {
    direction: 'IN',
    status: 'AWAITING_FUNDING',
    amount: '13.00',
    created: '2026-11-23T13:00:00',
  }); // a visit to a checkout: not counted
  await put(o, {
    direction: 'OUT',
    status: 'FAILED',
    amount: '14.00',
    created: '2026-11-22T10:00:00',
  }); // failed
  await put(o, {
    direction: 'IN',
    status: 'UNDER_REVIEW',
    amount: '15.00',
    created: '2026-11-22T11:00:00',
  }); // failed
  await put(o, {
    direction: 'IN',
    status: 'EXPIRED',
    amount: '16.00',
    created: '2026-11-21T11:00:00',
  }); // neither
  await put(o, {
    direction: 'OUT',
    status: 'CANCELLED',
    amount: '17.00',
    created: '2026-11-21T12:00:00',
  }); // neither
  await put(o, {
    direction: 'OUT',
    status: 'FAILED',
    amount: '18.00',
    created: '2026-10-20T12:00:00',
  }); // before the range
  // invoices
  await invoice(o, 'SENT', '500.00', '0.00', '2026-12-01');
  await invoice(o, 'OVERDUE', '300.00', '100.00', '2026-11-01');
  await invoice(o, 'VIEWED', '50.00', '0.00', '2026-11-30');
  await invoice(o, 'PAID', '1000.00', '1000.00', '2026-11-10');
  await invoice(o, 'DRAFT', '77.00', '0.00', '2026-12-10');
  await invoice(o, 'CANCELLED', '88.00', '0.00', '2026-12-10');
  const ctx = makeCtx(
    db,
    { kind: 'user', userId: org.userIds.owner as string, role: 'OWNER', emailVerified: true },
    o,
  );
  const viewer = makeCtx(
    db,
    { kind: 'user', userId: org.userIds.viewer as string, role: 'VIEWER', emailVerified: true },
    o,
  );
  return { org, ctx: ctx.ctx, viewer: viewer.ctx };
}

describe('dashboardSummary equals the hand-computed sums', () => {
  it('30 days: collected, paid out, fees, counts, outstanding and the per-day series', async () => {
    const { ctx } = await seeded();
    const s = await dashboardSummary(ctx, '30d');

    // collected = 1000.00 + 250.50 + 75.00 (the 999.00 completed before the range is not included)
    expect(s.collectedUnits).toBe(1_325_500_000n);
    // paid out = 400.00 + 60.25
    expect(s.paidOutUnits).toBe(460_250_000n);
    // fees = 5.00 + 1.25 + 0.37 + 1.00 + 0.15
    expect(s.feesUnits).toBe(7_770_000n);
    // created in range: 5 completed, pending = SETTLING out + AWAITING out + SETTLING in = 3, failed = FAILED + UNDER_REVIEW = 2
    expect(s.counts).toEqual({ pending: 3, completed: 5, failed: 2 });
    // outstanding = 500.00 + (300.00 − 100.00) + 50.00, listed by due date: overdue first
    expect(s.outstanding.totalUnits).toBe(750_000_000n);
    expect(s.outstanding.count).toBe(3);
    expect(s.outstanding.invoices.map((i) => [i.outstandingUnits, i.overdue])).toEqual([
      [200_000_000n, true],
      [50_000_000n, false],
      [500_000_000n, false],
    ]);

    expect(s.series).toHaveLength(30);
    expect(s.series[0]?.date).toBe('2026-10-26');
    expect(s.series[29]?.date).toBe('2026-11-24');
    const day = (d: string) => s.series.find((p) => p.date === d);
    expect(day('2026-11-24')).toMatchObject({ inUnits: 1_000_000_000n, outUnits: 400_000_000n });
    expect(day('2026-11-20')).toMatchObject({ inUnits: 325_500_000n, outUnits: 0n });
    expect(day('2026-11-01')).toMatchObject({ inUnits: 0n, outUnits: 60_250_000n });
    // The series adds up to the totals, and every other day is a real zero.
    expect(s.series.reduce((a, p) => a + p.inUnits, 0n)).toBe(s.collectedUnits);
    expect(s.series.reduce((a, p) => a + p.outUnits, 0n)).toBe(s.paidOutUnits);
    expect(s.series.filter((p) => p.inUnits === 0n && p.outUnits === 0n)).toHaveLength(27);
  });

  it('7 days: only what happened since 18 Nov', async () => {
    const { ctx } = await seeded();
    const s = await dashboardSummary(ctx, '7d');
    expect(s.from.toISOString()).toBe('2026-11-18T00:00:00.000Z');
    expect(s.series).toHaveLength(7);
    expect(s.collectedUnits).toBe(1_325_500_000n); // all three incoming were on 20 and 24 Nov
    expect(s.paidOutUnits).toBe(400_000_000n); // the 60.25 batch line (1 Nov) is out of range
    expect(s.feesUnits).toBe(7_620_000n); // 5.00 + 1.25 + 0.37 + 1.00
    expect(s.counts).toEqual({ pending: 3, completed: 4, failed: 2 });
  });

  it('another organization’s money never leaks in, and a viewer can read the same numbers', async () => {
    const a = await seeded();
    const b = await seeded();
    const sa = await dashboardSummary(a.ctx, '30d');
    const sb = await dashboardSummary(b.viewer, '30d');
    expect(sb.collectedUnits).toBe(sa.collectedUnits);
    const lonely = await createOrgFixture(db);
    const ctx = makeCtx(
      db,
      { kind: 'user', userId: lonely.userIds.owner as string, role: 'OWNER', emailVerified: true },
      lonely.orgId,
    ).ctx;
    const empty = await dashboardSummary(ctx, '30d');
    expect([empty.collectedUnits, empty.paidOutUnits, empty.feesUnits]).toEqual([0n, 0n, 0n]);
    expect(empty.series.every((p) => p.inUnits === 0n && p.outUnits === 0n)).toBe(true);
  });

  it('a new organization is "new" and the checklist ticks off as it gets set up', async () => {
    const org = await createOrgFixture(db);
    const ctx = makeCtx(
      db,
      { kind: 'user', userId: org.userIds.owner as string, role: 'OWNER', emailVerified: true },
      org.orgId,
    ).ctx;
    expect(await dashboardSummary(ctx)).toMatchObject({
      isNew: true,
      checklist: { wallet: false, recipient: false, invoice: false },
    });
    await createVerifiedWallet(db, org.orgId);
    expect((await dashboardSummary(ctx)).checklist).toEqual({
      wallet: true,
      recipient: false,
      invoice: false,
    });
    await db.recipient.create({
      data: {
        organizationId: org.orgId,
        chainId: 31337,
        type: 'BUSINESS',
        name: 'R',
        walletAddress: randomAddress(),
      },
    });
    await invoice(org.orgId, 'DRAFT', '10.00', '0.00', '2026-12-10');
    const done = await dashboardSummary(ctx);
    expect(done.checklist).toEqual({ wallet: true, recipient: true, invoice: true });
    expect(done.isNew).toBe(false);
  });

  it('rangeStart is the start of the UTC day (range − 1) days back', () => {
    expect(rangeStart(at('2026-11-24T23:59:59'), '30d').toISOString()).toBe(
      '2026-10-26T00:00:00.000Z',
    );
    expect(rangeStart(at('2026-11-24T00:00:00'), '7d').toISOString()).toBe(
      '2026-11-18T00:00:00.000Z',
    );
  });
});

describe('listPayments search and counterparties', () => {
  it('finds a payment by recipient or customer name, invoice number, reference and Transaction ID', async () => {
    const org = await createOrgFixture(db);
    const ctx = makeCtx(
      db,
      { kind: 'user', userId: org.userIds.owner as string, role: 'OWNER', emailVerified: true },
      org.orgId,
    ).ctx;
    const recipient = await db.recipient.create({
      data: {
        organizationId: org.orgId,
        chainId: 31337,
        type: 'BUSINESS',
        name: 'Zanzibar Studio',
        walletAddress: randomAddress(),
      },
    });
    const inv = await invoice(org.orgId, 'SENT', '120.00', '0.00', '2026-12-01');
    const customer = await db.customer.findUniqueOrThrow({ where: { id: inv.customerId } });
    const hash = randomTxHash();
    const out = await put(org.orgId, {
      direction: 'OUT',
      status: 'COMPLETED',
      amount: '9.00',
      created: '2026-11-24T10:00:00',
      completed: '2026-11-24T10:01:00',
      txHash: hash,
    });
    await db.payment.update({ where: { id: out.id }, data: { recipientId: recipient.id } }); // test-only setup
    const incoming = await put(org.orgId, {
      direction: 'IN',
      status: 'COMPLETED',
      amount: '120.00',
      created: '2026-11-24T11:00:00',
      completed: '2026-11-24T11:01:00',
    });
    await db.payment.update({ where: { id: incoming.id }, data: { invoiceId: inv.id } }); // test-only setup

    const ids = async (q: string) =>
      (await listPayments(ctx, { q, limit: 25 })).data.map((p) => p.id);
    expect(await ids('zanzibar')).toEqual([out.id]);
    expect(await ids(customer.name.toUpperCase())).toEqual([incoming.id]);
    expect(await ids(inv.number)).toEqual([incoming.id]);
    expect(await ids(hash.slice(4, 20))).toEqual([out.id]);
    expect(await ids(incoming.ref.slice(5, 25))).toEqual([incoming.id]);
    expect(await ids('no such thing')).toEqual([]);

    const page = await listPayments(ctx, { limit: 25 });
    const byId = new Map(page.data.map((p) => [p.id, p]));
    expect(byId.get(out.id)?.recipient?.name).toBe('Zanzibar Studio');
    expect(byId.get(incoming.id)?.invoice?.customer.name).toBe(customer.name);
  });
});
