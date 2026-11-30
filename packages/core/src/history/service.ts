import type { PaymentLinkStatus, PaymentStatus, Prisma } from '@tidewire/db';
import { decimalToBigInt } from '@tidewire/db';
import { assert, orgIdOf } from '../authz';
import type { Ctx } from '../context';
import { ValidationError } from '../errors';
import { orgClient } from '../tenant';
import type { HistoryFilter, HistoryQuery } from './schemas';

/**
 * The Individual's history: what the organization sent (OUT payments), received (IN payments) and requested (payment links),
 * newest first, as ONE list with one cursor. Every read is restricted to the active organization (an Individual's own
 * personal organization), so one person never sees another's rows.
 *
 * What counts as money that moved or is moving, not just an intent:
 * - Sent: every outgoing payment that was submitted for signing, including one still waiting and one that failed.
 *   Drafts, cancelled and expired ones are not history.
 * - Received: an incoming payment is created when a payer OPENS the checkout, so one that is still waiting for the payer
 *   (AWAITING_FUNDING) has received nothing yet and is left out; it shows once the payer's transaction is reported.
 * - Requests: every payment link the organization created, whatever its status.
 */

export type HistoryType = 'SENT' | 'RECEIVED' | 'REQUEST';

export interface HistoryEntry {
  /** Unique across the three kinds, safe as a React key. */
  key: string;
  type: HistoryType;
  /** When it was created: the order of the list. */
  at: Date;
  counterpartyName: string | null;
  counterpartyEmail: string | null;
  counterpartyAddress: string | null;
  /** A description, or a payment link's title. */
  detail: string | null;
  /** SENT: what the person paid (amount + fee). RECEIVED: what they received. REQUEST: the amount asked for. */
  amountUnits: bigint;
  tokenSymbol: string;
  chainId: number;
  /** A PaymentStatus for SENT and RECEIVED, a PaymentLinkStatus for REQUEST. */
  status: PaymentStatus | PaymentLinkStatus;
  txHash: string | null;
  /** Why a FAILED or UNDER_REVIEW payment ended that way (`reverted`, `tx_not_found`, ...); null otherwise and for requests. */
  failureCode: string | null;
}

export interface HistoryPage {
  data: HistoryEntry[];
  nextCursor: string | null;
}

export const SENT_STATUSES: readonly PaymentStatus[] = [
  'PENDING_APPROVAL',
  'AWAITING_FUNDING',
  'SETTLING',
  'SETTLED_ON_CHAIN',
  'PAYOUT_PROCESSING',
  'COMPLETED',
  'FAILED',
  'REFUNDED',
  'UNDER_REVIEW',
];
export const RECEIVED_STATUSES: readonly PaymentStatus[] = [
  'SETTLING',
  'SETTLED_ON_CHAIN',
  'COMPLETED',
  'FAILED',
  'REFUNDED',
  'UNDER_REVIEW',
];

const CURSOR = /^(\d{1,15})_([A-Za-z0-9]{1,40})$/;
const encodeCursor = (e: { at: Date; id: string }) => `${e.at.getTime()}_${e.id}`;

function decodeCursor(cursor: string | undefined): { at: Date; id: string } | null {
  if (!cursor) return null;
  const match = CURSOR.exec(cursor);
  if (!match) throw new ValidationError('Invalid cursor');
  return { at: new Date(Number(match[1])), id: match[2] as string };
}

/** Rows strictly after the cursor in (createdAt desc, id desc) order. */
const after = (c: { at: Date; id: string } | null) =>
  c ? { OR: [{ createdAt: { lt: c.at } }, { createdAt: c.at, id: { lt: c.id } }] } : {};

/** Which payments a tab shows: direction and the statuses that count as history (see the note at the top). */
function paymentKinds(filter: HistoryFilter): Prisma.PaymentWhereInput {
  const sent = { direction: 'OUT' as const, status: { in: [...SENT_STATUSES] } };
  const received = { direction: 'IN' as const, status: { in: [...RECEIVED_STATUSES] } };
  return filter === 'sent' ? sent : filter === 'received' ? received : { OR: [sent, received] };
}

const PAYMENT_INCLUDE = {
  recipient: { select: { name: true, email: true } },
  invoice: { select: { customer: { select: { name: true, email: true } } } },
  paymentLink: { select: { title: true } },
} as const;

type PaymentWithParty = Prisma.PaymentGetPayload<{ include: typeof PAYMENT_INCLUDE }>;

function fromPayment(p: PaymentWithParty): HistoryEntry & { id: string } {
  const sent = p.direction === 'OUT';
  const name = p.recipient?.name ?? p.invoice?.customer.name ?? null;
  return {
    id: p.id,
    key: `payment:${p.id}`,
    type: sent ? 'SENT' : 'RECEIVED',
    at: p.createdAt,
    counterpartyName: name,
    counterpartyEmail: p.recipient?.email ?? p.invoice?.customer.email ?? null,
    // OUT: the recipient's wallet. IN: the payer's wallet once it is known.
    counterpartyAddress: sent ? p.beneficiaryAddress : p.payerAddress,
    detail: p.description ?? p.paymentLink?.title ?? null,
    amountUnits: decimalToBigInt(p.netUnits),
    tokenSymbol: p.tokenSymbol,
    chainId: p.chainId,
    status: p.status,
    txHash: p.txHash,
    failureCode: p.failureCode,
  };
}

export async function listHistory(ctx: Ctx, query: HistoryQuery): Promise<HistoryPage> {
  const wantPayments = query.filter !== 'requests';
  const wantRequests = query.filter === 'all' || query.filter === 'requests';
  if (wantPayments) assert(ctx, 'payments:read');
  if (wantRequests) assert(ctx, 'links:read');

  const db = orgClient(ctx, orgIdOf(ctx));
  const cursor = decodeCursor(query.cursor);
  const take = query.limit + 1;
  const order = [{ createdAt: 'desc' as const }, { id: 'desc' as const }];

  const [payments, links] = await Promise.all([
    wantPayments
      ? db.payment.findMany({
          // Both parts can be an OR, so they sit in an AND and never overwrite each other.
          where: { AND: [after(cursor), paymentKinds(query.filter)] },
          include: PAYMENT_INCLUDE,
          orderBy: order,
          take,
        })
      : [],
    wantRequests ? db.paymentLink.findMany({ where: after(cursor), orderBy: order, take }) : [],
  ]);

  const entries: (HistoryEntry & { id: string })[] = [
    ...payments.map(fromPayment),
    ...links.map((l) => ({
      id: l.id,
      key: `request:${l.id}`,
      type: 'REQUEST' as const,
      at: l.createdAt,
      counterpartyName: null,
      counterpartyEmail: null,
      counterpartyAddress: null,
      detail: l.title,
      amountUnits: decimalToBigInt(l.amountUnits),
      tokenSymbol: l.tokenSymbol,
      chainId: 0,
      status: l.status,
      txHash: null,
      failureCode: null,
    })),
  ].sort((a, b) => b.at.getTime() - a.at.getTime() || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0));

  const page = entries.slice(0, query.limit);
  const last = page[page.length - 1];
  return {
    data: page.map(({ id: _id, ...entry }) => entry),
    nextCursor: entries.length > query.limit && last ? encodeCursor(last) : null,
  };
}
