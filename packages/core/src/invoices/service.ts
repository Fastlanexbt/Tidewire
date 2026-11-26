import { randomBytes } from 'node:crypto';
import type {
  Customer,
  DbClient,
  Invoice,
  InvoiceLineItem,
  InvoiceStatus,
  Payment,
  Prisma,
} from '@tidewire/db';
import { bigIntToDecimal, decimalToBigInt } from '@tidewire/db';
import { writeAudit } from '../audit';
import { assert, orgIdOf, requireVerifiedEmail, userIdOf } from '../authz';
import type { Ctx } from '../context';
import { createCustomerIn } from '../customers/service';
import { NotFoundError, ValidationError } from '../errors';
import { runInTransaction } from '../payments/tx';
import { orgClient } from '../tenant';
import { formatInvoiceNumber } from './parse';
import type { CreateInvoiceBody, ListInvoicesQuery } from './schemas';
import { computeInvoiceTotals } from './totals';

/**
 * Invoices of the active organization (API_SPECIFICATION §5, PAYMENT_ENGINE.md §1.2). Totals are ALWAYS recomputed
 * here from the line items; nothing the browser computed is trusted. The number comes from an atomic counter on the
 * organization, so two invoices created at once never share one. Editing a draft is after the hackathon: a draft
 * is corrected by duplicating it.
 */

const DAY = 24 * 3_600_000;

export type InvoiceWithItems = Invoice & { customer: Customer; lineItems: InvoiceLineItem[] };
export type InvoiceRow = Invoice & { customer: { id: string; name: string; email: string | null } };

/** 22 random URL-safe characters (about 128 bits): the public address of an invoice. */
export const newPublicId = (): string => randomBytes(16).toString('base64url');

export const outstandingUnits = (invoice: Pick<Invoice, 'totalUnits' | 'paidUnits'>): bigint =>
  decimalToBigInt(invoice.totalUnits) - decimalToBigInt(invoice.paidUnits);

async function nextNumber(tx: DbClient, organizationId: string): Promise<string> {
  // One atomic statement: the row is locked, incremented and read back, so concurrent creates get 1, 2, 3...
  const rows = await tx.$queryRaw<{ prefix: string; n: number }[]>`
    UPDATE "Organization" SET "nextInvoiceNumber" = "nextInvoiceNumber" + 1
    WHERE id = ${organizationId}
    RETURNING "invoicePrefix" AS prefix, "nextInvoiceNumber" - 1 AS n`;
  const row = rows[0];
  if (!row) throw new NotFoundError('Organization not found');
  return formatInvoiceNumber(row.prefix, row.n);
}

/** Creates a DRAFT with its line items and server-computed totals (customer chosen, or created inline). */
export async function createInvoice(ctx: Ctx, input: CreateInvoiceBody): Promise<InvoiceWithItems> {
  assert(ctx, 'invoices:manage');
  requireVerifiedEmail(ctx);
  const organizationId = orgIdOf(ctx);
  const createdById = userIdOf(ctx);

  const totals = computeInvoiceTotals({
    lines: input.lineItems,
    discountUnits: input.discount,
    taxBps: input.taxRate,
  });
  if (totals.totalUnits <= 0n) {
    throw new ValidationError('The invoice total must be greater than zero');
  }

  // A plain transaction (not forOrg): the organization's counter lives on the Organization row. Every read and
  // write below names the organization explicitly.
  return runInTransaction(ctx.db, async (tx) => {
    const customer = input.customerId
      ? await tx.customer.findFirst({ where: { id: input.customerId, organizationId } })
      : await createCustomerIn(tx, ctx, input.customer as NonNullable<typeof input.customer>);
    if (!customer) throw new NotFoundError('Customer not found');

    const number = await nextNumber(tx, organizationId);
    const invoice = await tx.invoice.create({
      data: {
        organizationId,
        customerId: customer.id,
        publicId: newPublicId(),
        number,
        status: 'DRAFT',
        issueDate: input.issueDate,
        dueDate: input.dueDate,
        subtotalUnits: bigIntToDecimal(totals.subtotalUnits),
        discountUnits: bigIntToDecimal(totals.discountUnits),
        taxBps: input.taxRate,
        taxUnits: bigIntToDecimal(totals.taxUnits),
        totalUnits: bigIntToDecimal(totals.totalUnits),
        notes: input.notes ?? null,
        footer: input.footer ?? null,
        createdById,
        lineItems: {
          create: input.lineItems.map((line, index) => ({
            position: index,
            description: line.description,
            quantityMilli: line.quantityMilli,
            unitPriceUnits: bigIntToDecimal(line.unitPriceUnits),
            amountUnits: bigIntToDecimal(totals.lineAmounts[index] ?? 0n),
          })),
        },
      },
      include: { customer: true, lineItems: { orderBy: { position: 'asc' } } },
    });
    await writeAudit(tx, {
      organizationId,
      actor: ctx.actor,
      action: 'invoice.created',
      targetType: 'Invoice',
      targetId: invoice.id,
      metadata: { number, totalUnits: totals.totalUnits.toString() },
    });
    return invoice;
  });
}

export interface InvoicePage {
  data: InvoiceRow[];
  nextCursor: string | null;
}

const STATUSES: readonly InvoiceStatus[] = [
  'DRAFT',
  'SENT',
  'VIEWED',
  'PARTIALLY_PAID',
  'PAID',
  'OVERDUE',
  'CANCELLED',
];

export async function listInvoices(ctx: Ctx, query: ListInvoicesQuery): Promise<InvoicePage> {
  assert(ctx, 'invoices:read');
  const statuses = (query.status ?? '')
    .split(',')
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean);
  const bad = statuses.find((s) => !STATUSES.includes(s as InvoiceStatus));
  if (bad) throw new ValidationError(`Unknown status: ${bad}`);
  const search = query.q?.trim();
  const now = ctx.clock.now();
  // The status a person sees is computed: a SENT/VIEWED invoice past its due date reads OVERDUE before the hourly job
  // has flipped it. The filters follow what is shown, so the Overdue tab has it and the Sent tab does not.
  const wantsOverdue = statuses.includes('OVERDUE');
  const open = statuses.filter((s) => s === 'SENT' || s === 'VIEWED') as InvoiceStatus[];
  const stored = statuses.filter((s) => s !== 'OVERDUE' && s !== 'SENT' && s !== 'VIEWED');
  const statusClauses: Prisma.InvoiceWhereInput[] = [
    ...(stored.length ? [{ status: { in: stored as InvoiceStatus[] } }] : []),
    ...(open.length
      ? [{ status: { in: open }, ...(wantsOverdue ? {} : { dueDate: { gte: now } }) }]
      : []),
    ...(wantsOverdue
      ? [
          { status: 'OVERDUE' as const },
          { status: { in: ['SENT', 'VIEWED'] as InvoiceStatus[] }, dueDate: { lt: now } },
        ]
      : []),
  ];
  const where: Prisma.InvoiceWhereInput = {
    ...(statusClauses.length ? { AND: [{ OR: statusClauses }] } : {}),
    ...(query.customerId ? { customerId: query.customerId } : {}),
    ...(search
      ? {
          OR: [
            { number: { contains: search, mode: 'insensitive' } },
            { customer: { name: { contains: search, mode: 'insensitive' } } },
          ],
        }
      : {}),
  };
  const rows = await orgClient(ctx, orgIdOf(ctx)).invoice.findMany({
    where,
    include: { customer: { select: { id: true, name: true, email: true } } },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: query.limit + 1,
    ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
  });
  const page = rows.slice(0, query.limit);
  return {
    data: page,
    nextCursor: rows.length > query.limit ? (page[page.length - 1]?.id ?? null) : null,
  };
}

export interface InvoiceSummary {
  /** Still to be collected: SENT, VIEWED and OVERDUE invoices, total minus paid. */
  outstandingUnits: bigint;
  /** The part of it past its due date. */
  overdueUnits: bigint;
  /** Invoices that became PAID in the last 30 days. */
  paidLast30DaysUnits: bigint;
}

export async function invoiceSummary(ctx: Ctx): Promise<InvoiceSummary> {
  assert(ctx, 'invoices:read');
  const db = orgClient(ctx, orgIdOf(ctx));
  const now = ctx.clock.now();
  const open = ['SENT', 'VIEWED', 'OVERDUE'] as InvoiceStatus[];
  const dec = (v: Prisma.Decimal | null | undefined) => (v ? decimalToBigInt(v) : 0n);
  const [all, late, paid] = await Promise.all([
    db.invoice.aggregate({
      where: { status: { in: open } },
      _sum: { totalUnits: true, paidUnits: true },
    }),
    db.invoice.aggregate({
      where: {
        OR: [{ status: 'OVERDUE' }, { status: { in: ['SENT', 'VIEWED'] }, dueDate: { lt: now } }],
      },
      _sum: { totalUnits: true, paidUnits: true },
    }),
    db.invoice.aggregate({
      where: { status: 'PAID', paidAt: { gte: new Date(now.getTime() - 30 * DAY) } },
      _sum: { totalUnits: true },
    }),
  ]);
  return {
    outstandingUnits: dec(all._sum.totalUnits) - dec(all._sum.paidUnits),
    overdueUnits: dec(late._sum.totalUnits) - dec(late._sum.paidUnits),
    paidLast30DaysUnits: dec(paid._sum.totalUnits),
  };
}

export type InvoiceDetail = InvoiceWithItems & { payments: Payment[] };

export async function getInvoice(ctx: Ctx, id: string): Promise<InvoiceDetail> {
  assert(ctx, 'invoices:read');
  const invoice = await orgClient(ctx, orgIdOf(ctx)).invoice.findUnique({
    where: { id },
    include: {
      customer: true,
      lineItems: { orderBy: { position: 'asc' } },
      payments: { orderBy: { createdAt: 'desc' } },
    },
  });
  if (!invoice) throw new NotFoundError('Invoice not found');
  return invoice;
}

/** A new DRAFT with the same customer and lines, issued today with the same payment term, under the next number. */
export async function duplicateInvoice(ctx: Ctx, id: string): Promise<InvoiceWithItems> {
  const source = await getInvoice(ctx, id);
  assert(ctx, 'invoices:manage');
  const today = ctx.clock.now();
  const term = source.dueDate.getTime() - source.issueDate.getTime();
  const body: CreateInvoiceBody = {
    customerId: source.customerId,
    issueDate: today,
    dueDate: new Date(today.getTime() + (term > 0 ? term : 0)),
    lineItems: source.lineItems.map((l) => ({
      description: l.description,
      quantityMilli: l.quantityMilli,
      unitPriceUnits: decimalToBigInt(l.unitPriceUnits),
    })),
    discount: decimalToBigInt(source.discountUnits),
    taxRate: source.taxBps,
    notes: source.notes ?? undefined,
    footer: source.footer ?? undefined,
  };
  return createInvoice(ctx, body);
}
