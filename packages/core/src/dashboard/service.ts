import type { InvoiceStatus, PaymentStatus } from '@tidewire/db';
import { decimalToBigInt } from '@tidewire/db';
import { assert, orgIdOf } from '../authz';
import type { Ctx } from '../context';
import { orgClient } from '../tenant';

/**
 * The Overview numbers (API_SPECIFICATION §9 `/dashboard/summary`, DESIGN_SYSTEM §5 "Overview"). Every figure is an
 * exact sum of `bigint` base units over the organization's own rows, so it can be checked by hand:
 *
 *   collected  = Σ amount of COMPLETED incoming payments completed in the range   (what customers paid)
 *   paid out   = Σ amount of COMPLETED outgoing payments completed in the range    (what recipients got)
 *   fees       = Σ fee of both                                                     (what Tidewire's router charged)
 *   counts     = payments CREATED in the range, by what they are now:
 *                pending (in flight, or an outgoing payment not signed yet), completed, failed (FAILED or UNDER_REVIEW)
 *   outstanding= invoices still to be paid (SENT, VIEWED, OVERDUE): total − paid
 *   series     = completed incoming / outgoing amount per UTC day, one point per day of the range (zeros included)
 */

export const DASHBOARD_RANGES = { '7d': 7, '30d': 30, '90d': 90 } as const;
export type DashboardRange = keyof typeof DASHBOARD_RANGES;

const DAY = 86_400_000;

export interface DashboardSeriesPoint {
  /** UTC calendar day, `YYYY-MM-DD`. */
  date: string;
  inUnits: bigint;
  outUnits: bigint;
}

export interface OutstandingInvoice {
  id: string;
  number: string;
  customerName: string;
  dueDate: Date;
  outstandingUnits: bigint;
  overdue: boolean;
}

export interface DashboardSummary {
  range: DashboardRange;
  from: Date;
  to: Date;
  collectedUnits: bigint;
  paidOutUnits: bigint;
  feesUnits: bigint;
  counts: { pending: number; completed: number; failed: number };
  outstanding: { totalUnits: bigint; count: number; invoices: OutstandingInvoice[] };
  series: DashboardSeriesPoint[];
  /** Nothing has happened yet (no payment, no invoice): the Overview shows the setup checklist instead of the numbers. */
  isNew: boolean;
  checklist: { wallet: boolean; recipient: boolean; invoice: boolean };
}

const PENDING: readonly PaymentStatus[] = [
  'PENDING_APPROVAL',
  'SETTLING',
  'SETTLED_ON_CHAIN',
  'PAYOUT_PROCESSING',
];
const OUTSTANDING: readonly InvoiceStatus[] = ['SENT', 'VIEWED', 'OVERDUE'];

export const utcDay = (d: Date): string => d.toISOString().slice(0, 10);

/** The first instant of the range: the start of the UTC day `days − 1` days before today, so a "30 day" range has 30 days. */
export function rangeStart(now: Date, range: DashboardRange): Date {
  const today = new Date(`${utcDay(now)}T00:00:00.000Z`);
  return new Date(today.getTime() - (DASHBOARD_RANGES[range] - 1) * DAY);
}

export async function dashboardSummary(
  ctx: Ctx,
  range: DashboardRange = '30d',
): Promise<DashboardSummary> {
  assert(ctx, 'payments:read');
  assert(ctx, 'invoices:read');
  const db = orgClient(ctx, orgIdOf(ctx));
  const now = ctx.clock.now();
  const from = rangeStart(now, range);

  const [completed, created, invoices, wallets, recipients, invoiceCount, paymentCount] =
    await Promise.all([
      db.payment.findMany({
        where: { status: 'COMPLETED', completedAt: { gte: from, lte: now } },
        select: { direction: true, amountUnits: true, feeUnits: true, completedAt: true },
      }),
      db.payment.findMany({
        where: { createdAt: { gte: from, lte: now } },
        select: { status: true, direction: true },
      }),
      db.invoice.findMany({
        where: { status: { in: [...OUTSTANDING] } },
        select: {
          id: true,
          number: true,
          status: true,
          dueDate: true,
          totalUnits: true,
          paidUnits: true,
          customer: { select: { name: true } },
        },
        orderBy: [{ dueDate: 'asc' }, { id: 'asc' }],
        take: 500,
      }),
      db.wallet.count({ where: { verifiedAt: { not: null } } }),
      db.recipient.count({ where: { archivedAt: null } }),
      db.invoice.count(),
      db.payment.count(),
    ]);

  let collectedUnits = 0n;
  let paidOutUnits = 0n;
  let feesUnits = 0n;
  const byDay = new Map<string, { inUnits: bigint; outUnits: bigint }>();
  for (const p of completed) {
    const amount = decimalToBigInt(p.amountUnits);
    feesUnits += decimalToBigInt(p.feeUnits);
    const key = utcDay(p.completedAt as Date);
    const day = byDay.get(key) ?? { inUnits: 0n, outUnits: 0n };
    if (p.direction === 'IN') {
      collectedUnits += amount;
      day.inUnits += amount;
    } else {
      paidOutUnits += amount;
      day.outUnits += amount;
    }
    byDay.set(key, day);
  }

  const series: DashboardSeriesPoint[] = [];
  for (let i = 0; i < DASHBOARD_RANGES[range]; i++) {
    const date = utcDay(new Date(from.getTime() + i * DAY));
    series.push({ date, ...(byDay.get(date) ?? { inUnits: 0n, outUnits: 0n }) });
  }

  const counts = { pending: 0, completed: 0, failed: 0 };
  for (const p of created) {
    if (p.status === 'COMPLETED') counts.completed += 1;
    else if (p.status === 'FAILED' || p.status === 'UNDER_REVIEW') counts.failed += 1;
    else if (
      PENDING.includes(p.status) ||
      (p.status === 'AWAITING_FUNDING' && p.direction === 'OUT')
    ) {
      counts.pending += 1;
    }
  }

  const open = invoices.map((i) => {
    const outstandingUnits = decimalToBigInt(i.totalUnits) - decimalToBigInt(i.paidUnits);
    return {
      id: i.id,
      number: i.number,
      customerName: i.customer.name,
      dueDate: i.dueDate,
      outstandingUnits,
      overdue: i.status === 'OVERDUE' || i.dueDate.getTime() < now.getTime(),
    };
  });
  let outstandingTotal = 0n;
  for (const i of open) outstandingTotal += i.outstandingUnits;

  return {
    range,
    from,
    to: now,
    collectedUnits,
    paidOutUnits,
    feesUnits,
    counts,
    outstanding: { totalUnits: outstandingTotal, count: open.length, invoices: open.slice(0, 5) },
    series,
    isNew: paymentCount === 0 && invoiceCount === 0,
    checklist: { wallet: wallets > 0, recipient: recipients > 0, invoice: invoiceCount > 0 },
  };
}
