import type {
  Payment,
  PaymentEvent,
  PaymentKind,
  PaymentStatus,
  Prisma,
  Recipient,
} from '@tidewire/db';
import { decimalToBigInt } from '@tidewire/db';
import { assert, orgIdOf } from '../authz';
import type { Ctx } from '../context';
import { ConflictError, InvalidTransitionError, NotFoundError, ValidationError } from '../errors';
import { orgClient } from '../tenant';
import { quoteFee } from './fees';
import type { CreatePayoutBody, ListPaymentsQuery, QuotePayoutBody } from './payout-schemas';
import { transition } from './state-machine';
import { createPayment } from './state-machine-writes';
import { runInTransaction } from './tx';

/**
 * Business payouts (PAYMENT_ENGINE.md §4.2 and §4.3, API_SPECIFICATION §7): quote, create, report the transaction,
 * cancel, list and read. Every status change still goes through `transition()`; this file only decides WHAT to
 * ask of it. The chain facts (router, token, the live payout fee) come in as `PayoutConfig`, read by the web app
 * from the deployed router, so core stays free of RPC code.
 */

export interface PayoutConfig {
  chainId: number;
  router: string;
  token: { address: string; symbol: string; decimals: number };
  /** The router's current payoutFeeBps() (cached for 60 s by the caller). */
  payoutFeeBps: number;
  /** The router's current collectionFeeBps(): the fee on invoices and links, taken from the merchant's side. */
  collectionFeeBps: number;
}

/** Everything the client needs to build the on-chain call, from the server's values only (never the form's). */
export interface PayoutTxParams {
  ref: string;
  chainId: number;
  router: string;
  token: string;
  recipient: string;
  amountUnits: bigint;
  feeUnits: bigint;
  /** amount + fee: what the sender's wallet is asked to approve, exactly. */
  senderPaysUnits: bigint;
}

export interface PayoutQuote {
  amountUnits: bigint;
  feeUnits: bigint;
  senderPaysUnits: bigint;
  feeBps: number;
  recipient: { id: string; name: string; walletAddress: string };
}

async function payableRecipient(ctx: Ctx, recipientId: string): Promise<Recipient> {
  const recipient = await orgClient(ctx, orgIdOf(ctx)).recipient.findUnique({
    where: { id: recipientId },
  });
  // Another organization's recipient is "not found", the same as one that does not exist.
  if (!recipient) throw new NotFoundError('Recipient not found');
  if (recipient.archivedAt) {
    throw new ValidationError('This recipient is archived. Restore it before paying them.');
  }
  return recipient;
}

export async function quotePayout(
  ctx: Ctx,
  input: QuotePayoutBody,
  config: PayoutConfig,
): Promise<PayoutQuote> {
  assert(ctx, 'payouts:create');
  const recipient = await payableRecipient(ctx, input.recipientId);
  const { feeUnits, netUnits } = quoteFee('OUT', input.amount, config.payoutFeeBps);
  return {
    amountUnits: input.amount,
    feeUnits,
    senderPaysUnits: netUnits,
    feeBps: config.payoutFeeBps,
    recipient: { id: recipient.id, name: recipient.name, walletAddress: recipient.walletAddress },
  };
}

/**
 * Creates the payout record and submits it, in ONE transaction: DRAFT → AWAITING_FUNDING (or PENDING_APPROVAL for
 * a multi-member org with an approval threshold, whose approval screen is after the hackathon). Returns the
 * payment and the parameters of the on-chain call.
 */
export async function createPayout(
  ctx: Ctx,
  input: CreatePayoutBody,
  config: PayoutConfig,
): Promise<{ payment: PaymentRow; tx: PayoutTxParams }> {
  assert(ctx, 'payouts:create');
  const organizationId = orgIdOf(ctx);
  const recipient = await payableRecipient(ctx, input.recipientId);

  // The money leaves a linked, verified wallet of the organization (the indexer checks the sender later).
  const wallets = await orgClient(ctx, organizationId).wallet.count({
    where: { chainId: config.chainId, verifiedAt: { not: null } },
  });
  if (wallets === 0) {
    throw new ValidationError('Connect a wallet to your organization before sending payments');
  }

  const payment = await runInTransaction(ctx.db, async (db) => {
    const inner: Ctx = { ...ctx, db };
    const draft = await createPayment(inner, {
      organizationId,
      direction: 'OUT',
      kind: 'PAYOUT',
      initialStatus: 'DRAFT',
      chainId: config.chainId,
      tokenAddress: config.token.address,
      tokenSymbol: config.token.symbol,
      tokenDecimals: config.token.decimals,
      amountUnits: input.amount,
      feeBps: config.payoutFeeBps,
      beneficiaryAddress: recipient.walletAddress,
      recipientId: recipient.id,
      description: input.description,
      payoutMethod: 'WALLET',
    });
    return (await transition(inner, draft.id, 'submit')).payment;
  });
  return {
    payment: {
      ...payment,
      recipient: { id: recipient.id, name: recipient.name },
      invoice: null,
      paymentLink: null,
    },
    tx: payoutTxParams(payment, config),
  };
}

/** The on-chain call for a stored payout, rebuilt from the row (so a reload shows the same values). */
export function payoutTxParams(payment: Payment, config: PayoutConfig): PayoutTxParams {
  const amountUnits = decimalToBigInt(payment.quotedAmountUnits);
  const { feeUnits, netUnits } = quoteFee('OUT', amountUnits, payment.feeBpsQuoted);
  return {
    ref: payment.ref,
    chainId: payment.chainId,
    router: config.router,
    token: payment.tokenAddress,
    recipient: payment.beneficiaryAddress,
    amountUnits,
    feeUnits,
    senderPaysUnits: netUnits,
  };
}

async function ownPayout(ctx: Ctx, paymentId: string): Promise<Payment> {
  const payment = await orgClient(ctx, orgIdOf(ctx)).payment.findUnique({
    where: { id: paymentId },
  });
  if (!payment) throw new NotFoundError('Payment not found');
  if (payment.direction !== 'OUT') throw new ValidationError('This is not a payout');
  return payment;
}

/**
 * POST /payments/{id}/submitted: the browser says it sent the transaction. This only moves the payment to
 * SETTLING ("Confirming on QIE"); the indexer, not this call, is what ever completes it (CLAUDE.md rule 4).
 */
export async function reportPayoutTx(
  ctx: Ctx,
  paymentId: string,
  txHash: string,
): Promise<Payment> {
  assert(ctx, 'payouts:create');
  const own = await ownPayout(ctx, paymentId);
  // The indexer can be faster than the browser: three confirmations may pass before this call arrives. A payment
  // that already carries THIS transaction (settled from the chain event) is simply reported: nothing to change.
  if (own.txHash !== null && own.txHash.toLowerCase() === txHash.toLowerCase()) return own;
  const clash = await ctx.db.payment.findFirst({
    where: { txHash: { equals: txHash, mode: 'insensitive' }, id: { not: paymentId } },
    select: { id: true },
  });
  if (clash) throw new ConflictError('This Transaction ID is already attached to another payment');
  try {
    return (await transition(ctx, paymentId, 'reportTx', { txHash })).payment;
  } catch (error) {
    // The indexer settled the payment between the read above and this write: it now carries this very
    // transaction, so the report has already been made for us.
    if (error instanceof InvalidTransitionError) {
      const now = await ownPayout(ctx, paymentId);
      if (now.txHash !== null && now.txHash.toLowerCase() === txHash.toLowerCase()) return now;
    }
    throw error;
  }
}

export async function cancelPayout(ctx: Ctx, paymentId: string): Promise<Payment> {
  assert(ctx, 'payouts:create');
  await ownPayout(ctx, paymentId);
  return (await transition(ctx, paymentId, 'cancel', { reason: 'cancelled by the sender' }))
    .payment;
}

// ── reading ────────────────────────────────────────────────────────────────────────────────────────

/** A payment with who is on the other side: the recipient (outgoing), or the customer / link it was paid through (incoming). */
export type PaymentRow = Payment & {
  recipient: { id: string; name: string } | null;
  invoice: { number: string; customer: { name: string } } | null;
  paymentLink: { title: string } | null;
};
const COUNTERPARTY_INCLUDE = {
  recipient: { select: { id: true, name: true } },
  invoice: { select: { number: true, customer: { select: { name: true } } } },
  paymentLink: { select: { title: true } },
} as const;
export interface PaymentPage {
  data: PaymentRow[];
  nextCursor: string | null;
}

const STATUSES: readonly PaymentStatus[] = [
  'DRAFT',
  'PENDING_APPROVAL',
  'AWAITING_FUNDING',
  'SETTLING',
  'SETTLED_ON_CHAIN',
  'PAYOUT_PROCESSING',
  'COMPLETED',
  'FAILED',
  'CANCELLED',
  'EXPIRED',
  'REFUNDED',
  'UNDER_REVIEW',
];
const KINDS: readonly PaymentKind[] = [
  'INVOICE',
  'PAYMENT_LINK',
  'PAYOUT',
  'BATCH_PAYOUT',
  'TRANSFER',
  'INTERNAL_TRANSFER',
];

function pick<T extends string>(csv: string | undefined, allowed: readonly T[], what: string): T[] {
  if (!csv) return [];
  const values = csv
    .split(',')
    .map((v) => v.trim().toUpperCase())
    .filter(Boolean);
  const bad = values.find((v) => !allowed.includes(v as T));
  if (bad) throw new ValidationError(`Unknown ${what}: ${bad}`);
  return values as T[];
}

export async function listPayments(ctx: Ctx, query: ListPaymentsQuery): Promise<PaymentPage> {
  assert(ctx, 'payments:read');
  const statuses = pick(query.status, STATUSES, 'status');
  const kinds = pick(query.kind, KINDS, 'kind');
  const search = query.q?.trim();
  const where: Prisma.PaymentWhereInput = {
    ...(query.direction ? { direction: query.direction } : {}),
    ...(kinds.length ? { kind: { in: kinds } } : {}),
    ...(statuses.length ? { status: { in: statuses } } : {}),
    ...(query.from || query.to
      ? {
          createdAt: {
            ...(query.from ? { gte: query.from } : {}),
            ...(query.to ? { lte: query.to } : {}),
          },
        }
      : {}),
    ...(search
      ? {
          OR: [
            { description: { contains: search, mode: 'insensitive' } },
            { txHash: { contains: search, mode: 'insensitive' } },
            { ref: { contains: search, mode: 'insensitive' } },
            { recipient: { name: { contains: search, mode: 'insensitive' } } },
            { invoice: { customer: { name: { contains: search, mode: 'insensitive' } } } },
            { invoice: { number: { contains: search, mode: 'insensitive' } } },
            { paymentLink: { title: { contains: search, mode: 'insensitive' } } },
          ],
        }
      : {}),
  };
  const rows = await orgClient(ctx, orgIdOf(ctx)).payment.findMany({
    where,
    include: COUNTERPARTY_INCLUDE,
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

export type PaymentDetail = PaymentRow & { events: PaymentEvent[] };

export async function getPayment(ctx: Ctx, paymentId: string): Promise<PaymentDetail> {
  assert(ctx, 'payments:read');
  const payment = await orgClient(ctx, orgIdOf(ctx)).payment.findUnique({
    where: { id: paymentId },
    include: {
      ...COUNTERPARTY_INCLUDE,
      events: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] },
    },
  });
  if (!payment) throw new NotFoundError('Payment not found');
  return payment;
}
