import type { DbClient, Invoice, Payment, PaymentLink } from '@tidewire/db';
import { decimalToBigInt } from '@tidewire/db';
import type { Ctx } from '../context';
import { DomainError, InvalidTransitionError, NotFoundError } from '../errors';
import { outstandingUnits } from '../invoices/service';
import { quoteFee } from '../payments/fees';
import type { PayoutConfig } from '../payments/payouts';
import { transition } from '../payments/state-machine';
import { createPayment } from '../payments/state-machine-writes';

/**
 * The PUBLIC side of getting paid (PAYMENT_ENGINE.md §4.1, API_SPECIFICATION §10): one checkout for invoices and for
 * payment links. Nobody here is signed in, so every function takes a `public` actor context (or just the database
 * for reads) and the unguessable `publicId` / `slug` / payment `ref` is the only key. The payer always pays the FULL
 * outstanding amount: there is no amount parameter anywhere in this file.
 */

const MINUTE = 60_000;
const INTENT_REUSE_MS = 30 * MINUTE;

/** 409: the invoice or link cannot be paid right now. `reason` is for the screen; the message is plain words. */
export class CheckoutUnavailableError extends DomainError {
  constructor(
    readonly reason: 'paid' | 'cancelled' | 'expired' | 'disabled' | 'suspended' | 'no_wallet',
    message: string,
  ) {
    super('checkout_unavailable', message, 409);
  }
}

export interface PublicOrg {
  name: string;
  logoUrl: string | null;
}

async function loadOrg(db: DbClient, organizationId: string) {
  const org = await db.organization.findUniqueOrThrow({
    where: { id: organizationId },
    select: { id: true, name: true, logoUrl: true, status: true },
  });
  const wallet = await db.wallet.findFirst({
    where: { organizationId, isReceiving: true, verifiedAt: { not: null } },
    orderBy: { createdAt: 'asc' },
    select: { address: true, chainId: true },
  });
  return { org, wallet };
}

/** The address the merchant's payments go to (public: it is in every payment's transaction). Null when there is none. */
export async function receivingWalletAddress(
  db: DbClient,
  organizationId: string,
): Promise<string | null> {
  const { wallet } = await loadOrg(db, organizationId);
  return wallet?.address ?? null;
}

// ── the invoice and the link, as a payer sees them ─────────────────────────────────────────────────

export async function findPublicInvoice(db: DbClient, publicId: string) {
  const invoice = await db.invoice.findUnique({
    where: { publicId },
    include: { customer: true, lineItems: { orderBy: { position: 'asc' } } },
  });
  // A draft does not exist yet as far as the world is concerned.
  if (!invoice || invoice.status === 'DRAFT') throw new NotFoundError('Invoice not found');
  const { org } = await loadOrg(db, invoice.organizationId);
  return { invoice, org: { name: org.name, logoUrl: org.logoUrl } as PublicOrg };
}

/** The first view by someone who is not a member of the organization: SENT → VIEWED, once. */
export async function markInvoiceViewed(db: DbClient, publicId: string, at: Date): Promise<void> {
  await db.invoice.updateMany({
    where: { publicId, status: 'SENT' },
    data: { status: 'VIEWED', firstViewedAt: at },
  });
}

export async function findPublicLink(db: DbClient, slug: string) {
  const link = await db.paymentLink.findUnique({ where: { slug } });
  if (!link) throw new NotFoundError('Payment link not found');
  const { org } = await loadOrg(db, link.organizationId);
  return { link, org: { name: org.name, logoUrl: org.logoUrl } as PublicOrg };
}

/** What state a link is in for a visitor right now (a past `expiresAt` counts before the hourly job has run). */
export function linkState(
  link: PaymentLink,
  now: Date,
): 'ACTIVE' | 'PAID' | 'EXPIRED' | 'DISABLED' {
  if (link.status === 'ACTIVE' && link.expiresAt && link.expiresAt.getTime() <= now.getTime()) {
    return 'EXPIRED';
  }
  return link.status;
}

/** The status a payer is shown for an invoice: SENT/VIEWED past the due date read as OVERDUE before the job runs. */
export function invoiceState(
  invoice: Pick<Invoice, 'status' | 'dueDate'>,
  now: Date,
): Invoice['status'] {
  if (
    (invoice.status === 'SENT' || invoice.status === 'VIEWED') &&
    invoice.dueDate.getTime() < now.getTime()
  ) {
    return 'OVERDUE';
  }
  return invoice.status;
}

// ── the intent ─────────────────────────────────────────────────────────────────────────────────────

export interface Intent {
  paymentId: string;
  ref: string;
  chainId: number;
  router: string;
  token: string;
  tokenSymbol: string;
  tokenDecimals: number;
  amountUnits: bigint;
  feeUnits: bigint;
  feeBps: number;
  /** amount − fee: what the merchant receives (the fee comes out of the merchant's side). */
  merchantReceivesUnits: bigint;
  merchant: string;
  expiresAt: Date;
}

export type IntentTarget = { kind: 'invoice'; publicId: string } | { kind: 'link'; slug: string };

function toIntent(payment: Payment, config: PayoutConfig): Intent {
  const amountUnits = decimalToBigInt(payment.quotedAmountUnits);
  const { feeUnits, netUnits } = quoteFee('IN', amountUnits, payment.feeBpsQuoted);
  return {
    paymentId: payment.id,
    ref: payment.ref,
    chainId: payment.chainId,
    router: config.router,
    token: payment.tokenAddress,
    tokenSymbol: payment.tokenSymbol,
    tokenDecimals: payment.tokenDecimals,
    amountUnits,
    feeUnits,
    feeBps: payment.feeBpsQuoted,
    merchantReceivesUnits: netUnits,
    merchant: payment.beneficiaryAddress,
    expiresAt: payment.expiresAt ?? new Date(payment.createdAt.getTime() + INTENT_REUSE_MS),
  };
}

/**
 * Creates (or reuses) the payment the payer will sign for. Refused with a plain reason when the invoice is paid,
 * cancelled, the link is expired, disabled or already paid, the organization is suspended, or it has no receiving wallet.
 * An unused intent for the same invoice or single-use link, made within 30 minutes, is returned again (no ref spam);
 * a reusable link always gets a fresh intent because a ref can be settled only once.
 */
export async function createIntent(
  ctx: Ctx,
  target: IntentTarget,
  config: PayoutConfig,
): Promise<Intent> {
  const now = ctx.clock.now();
  let organizationId: string;
  let amountUnits: bigint;
  let parent: { invoiceId?: string; paymentLinkId?: string };
  let reusable = true;
  let description: string;

  if (target.kind === 'invoice') {
    const { invoice } = await findPublicInvoice(ctx.db, target.publicId);
    if (invoice.status === 'PAID')
      throw new CheckoutUnavailableError('paid', 'This invoice has already been paid');
    if (invoice.status === 'CANCELLED')
      throw new CheckoutUnavailableError('cancelled', 'This invoice was cancelled');
    organizationId = invoice.organizationId;
    amountUnits = outstandingUnits(invoice);
    if (amountUnits <= 0n)
      throw new CheckoutUnavailableError('paid', 'This invoice has already been paid');
    parent = { invoiceId: invoice.id };
    description = `Invoice ${invoice.number}`;
  } else {
    const { link } = await findPublicLink(ctx.db, target.slug);
    const state = linkState(link, now);
    if (state === 'PAID')
      throw new CheckoutUnavailableError('paid', 'This link has already been paid');
    if (state === 'EXPIRED') throw new CheckoutUnavailableError('expired', 'This link has expired');
    if (state === 'DISABLED')
      throw new CheckoutUnavailableError('disabled', 'This link is no longer active');
    organizationId = link.organizationId;
    amountUnits = decimalToBigInt(link.amountUnits);
    parent = { paymentLinkId: link.id };
    reusable = link.singleUse; // a reusable link never shares one ref between payers
    description = link.title;
  }

  const { org, wallet } = await loadOrg(ctx.db, organizationId);
  if (org.status !== 'ACTIVE') {
    throw new CheckoutUnavailableError(
      'suspended',
      'This merchant is not accepting payments right now',
    );
  }
  if (!wallet || wallet.chainId !== config.chainId) {
    throw new CheckoutUnavailableError('no_wallet', 'This merchant cannot receive payments yet');
  }

  if (reusable) {
    const existing = await ctx.db.payment.findFirst({
      where: {
        ...parent,
        status: 'AWAITING_FUNDING',
        txHash: null,
        expiresAt: { gt: now },
        createdAt: { gte: new Date(now.getTime() - INTENT_REUSE_MS) },
      },
      orderBy: { createdAt: 'desc' },
    });
    if (existing && decimalToBigInt(existing.quotedAmountUnits) === amountUnits) {
      return toIntent(existing, config);
    }
  }

  const payment = await createPayment(
    { ...ctx, orgId: organizationId },
    {
      organizationId,
      direction: 'IN',
      kind: target.kind === 'invoice' ? 'INVOICE' : 'PAYMENT_LINK',
      initialStatus: 'AWAITING_FUNDING',
      chainId: config.chainId,
      tokenAddress: config.token.address,
      tokenSymbol: config.token.symbol,
      tokenDecimals: config.token.decimals,
      amountUnits,
      feeBps: config.collectionFeeBps,
      beneficiaryAddress: wallet.address,
      description,
      ...parent,
    },
  );
  return toIntent(payment, config);
}

// ── reporting and polling (the ref is the bearer secret) ───────────────────────────────────────────

async function paymentByRef(db: DbClient, paymentId: string, ref: string): Promise<Payment> {
  const payment = await db.payment.findUnique({ where: { id: paymentId } });
  // Wrong ref, wrong id and "not a checkout payment" all read the same: not found.
  if (
    !payment ||
    payment.direction !== 'IN' ||
    (payment.kind !== 'INVOICE' && payment.kind !== 'PAYMENT_LINK') ||
    payment.ref.toLowerCase() !== ref.toLowerCase()
  ) {
    throw new NotFoundError('Payment not found');
  }
  return payment;
}

/** The payer's browser says it sent the transaction: SETTLING at most. The indexer is what completes it. */
export async function reportPublicTx(
  ctx: Ctx,
  paymentId: string,
  input: { ref: string; txHash: string },
): Promise<Payment> {
  const payment = await paymentByRef(ctx.db, paymentId, input.ref);
  if (payment.txHash !== null && payment.txHash.toLowerCase() === input.txHash.toLowerCase()) {
    return payment; // the indexer was faster than the browser, or this is a retry
  }
  try {
    const done = await transition(
      { ...ctx, orgId: payment.organizationId, actor: { kind: 'public' } },
      payment.id,
      'reportTx',
      { txHash: input.txHash, ref: input.ref },
    );
    return done.payment;
  } catch (error) {
    if (error instanceof InvalidTransitionError) {
      const now = await paymentByRef(ctx.db, paymentId, input.ref);
      if (now.txHash !== null && now.txHash.toLowerCase() === input.txHash.toLowerCase())
        return now;
    }
    throw error;
  }
}

export interface PublicPaymentStatus {
  paymentId: string;
  status: Payment['status'];
  txHash: string | null;
  amountUnits: bigint;
  feeUnits: bigint;
  netUnits: bigint;
  tokenSymbol: string;
  chainId: number;
  failureCode: string | null;
}

export async function getPublicPaymentStatus(
  db: DbClient,
  paymentId: string,
  ref: string,
): Promise<PublicPaymentStatus> {
  const p = await paymentByRef(db, paymentId, ref);
  return {
    paymentId: p.id,
    status: p.status,
    txHash: p.txHash,
    amountUnits: decimalToBigInt(p.amountUnits),
    feeUnits: decimalToBigInt(p.feeUnits),
    netUnits: decimalToBigInt(p.netUnits),
    tokenSymbol: p.tokenSymbol,
    chainId: p.chainId,
    failureCode: p.failureCode,
  };
}

// ── the receipt ────────────────────────────────────────────────────────────────────────────────────

export interface Receipt {
  paymentId: string;
  completedAt: Date;
  direction: 'IN' | 'OUT';
  organizationName: string;
  /** The other party: the customer (invoice), the recipient (payout), or the link's title. */
  counterparty: string | null;
  reference: string | null;
  amountUnits: bigint;
  feeUnits: bigint;
  netUnits: bigint;
  tokenSymbol: string;
  chainId: number;
  txHash: string;
  payerAddress: string | null;
  beneficiaryAddress: string;
}

/** Only COMPLETED payments have a receipt. The payment id is the (unguessable) address of it. */
export async function getReceipt(db: DbClient, paymentId: string): Promise<Receipt> {
  const p = await db.payment.findUnique({
    where: { id: paymentId },
    include: {
      organization: { select: { name: true } },
      invoice: { select: { number: true, customer: { select: { name: true } } } },
      paymentLink: { select: { title: true } },
      recipient: { select: { name: true } },
    },
  });
  if (!p || p.status !== 'COMPLETED' || !p.txHash) throw new NotFoundError('Receipt not found');
  return {
    paymentId: p.id,
    completedAt: p.completedAt ?? p.settledAt ?? p.updatedAt,
    direction: p.direction,
    organizationName: p.organization.name,
    // A payment link's payer is anonymous (its title is the reference, below), so there is no counterparty name.
    counterparty: p.invoice?.customer.name ?? p.recipient?.name ?? null,
    reference: p.invoice ? `Invoice ${p.invoice.number}` : (p.description ?? null),
    amountUnits: decimalToBigInt(p.amountUnits),
    feeUnits: decimalToBigInt(p.feeUnits),
    netUnits: decimalToBigInt(p.netUnits),
    tokenSymbol: p.tokenSymbol,
    chainId: p.chainId,
    txHash: p.txHash,
    payerAddress: p.payerAddress,
    beneficiaryAddress: p.beneficiaryAddress,
  };
}
