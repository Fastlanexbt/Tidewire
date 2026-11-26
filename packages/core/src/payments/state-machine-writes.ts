import type { DbClient, Payment, PaymentKind, PayoutMethod, Prisma } from '@tidewire/db';
import { bigIntToDecimal } from '@tidewire/db';
import { writeAudit } from '../audit';
import { requireVerifiedEmail } from '../authz';
import type { Ctx } from '../context';
import { NotFoundError, ValidationError } from '../errors';
import { quoteFee } from './fees';
import { mirrorRef, newRef } from './ref';
import type { SettlementEvent } from './types';
import { toJsonSafe } from './types';
import { eventSourceFor, runInTransaction } from './tx';

/**
 * The ONLY places a Payment row is created (the engine in state-machine.ts is the only place one is
 * updated). A lint-style test enforces this, so every payment starts with a PaymentEvent and a valid status.
 */

const IN_KINDS: readonly PaymentKind[] = ['INVOICE', 'PAYMENT_LINK'];
const OUT_KINDS: readonly PaymentKind[] = [
  'PAYOUT',
  'BATCH_PAYOUT',
  'TRANSFER',
  'INTERNAL_TRANSFER',
];

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

export interface CreatePaymentInput {
  organizationId: string;
  direction: 'IN' | 'OUT';
  kind: PaymentKind;
  /** DRAFT for payouts that go through submit(); AWAITING_FUNDING for public checkout intents. */
  initialStatus: 'DRAFT' | 'AWAITING_FUNDING';
  chainId: number;
  tokenAddress: string;
  tokenSymbol: string;
  tokenDecimals: number;
  /** IN: what the payer sends. OUT: what the recipient gets. */
  amountUnits: bigint;
  /** The quoted fee in basis points (collection fee for IN, payout fee for OUT). */
  feeBps: number;
  /** IN: the org's receiving wallet. OUT: the recipient's wallet. */
  beneficiaryAddress: string;
  invoiceId?: string;
  paymentLinkId?: string;
  recipientId?: string;
  batchId?: string;
  description?: string;
  payoutMethod?: PayoutMethod;
  createdById?: string;
  expiresAt?: Date;
  ref?: string;
}

/** Creates a payment with its first PaymentEvent (and an audit row for signed-in actors), atomically. */
export async function createPayment(ctx: Ctx, input: CreatePaymentInput): Promise<Payment> {
  const allowed = input.direction === 'IN' ? IN_KINDS : OUT_KINDS;
  if (!allowed.includes(input.kind))
    throw new ValidationError(`A ${input.kind} payment cannot have direction ${input.direction}`);
  requireVerifiedEmail(ctx); // SECURITY §4: no payment objects for an unverified user
  if (input.amountUnits <= 0n) throw new ValidationError('amount must be greater than 0');
  if (!input.beneficiaryAddress) throw new ValidationError('beneficiaryAddress is required');
  if (
    (ctx.actor.kind === 'user' || ctx.actor.kind === 'public') &&
    ctx.orgId !== input.organizationId
  ) {
    throw new NotFoundError('Organization not found');
  }

  const { feeUnits, netUnits } = quoteFee(input.direction, input.amountUnits, input.feeBps);
  const now = ctx.clock.now();
  const expiresAt =
    input.expiresAt ??
    (input.initialStatus === 'AWAITING_FUNDING'
      ? new Date(now.getTime() + (input.direction === 'IN' ? 30 * MINUTE : 24 * HOUR))
      : null);

  return runInTransaction(ctx.db, async (tx) => {
    const payment = await tx.payment.create({
      data: {
        organizationId: input.organizationId,
        direction: input.direction,
        kind: input.kind,
        status: input.initialStatus,
        invoiceId: input.invoiceId,
        paymentLinkId: input.paymentLinkId,
        recipientId: input.recipientId,
        batchId: input.batchId,
        ref: input.ref ?? newRef(),
        chainId: input.chainId,
        tokenAddress: input.tokenAddress,
        tokenSymbol: input.tokenSymbol,
        tokenDecimals: input.tokenDecimals,
        // The quote is fixed here and never changes (a DB trigger forbids it); amountUnits may later be
        // replaced by the on-chain amount if an admin accepts an under/over-payment.
        quotedAmountUnits: bigIntToDecimal(input.amountUnits),
        amountUnits: bigIntToDecimal(input.amountUnits),
        feeUnits: bigIntToDecimal(feeUnits),
        netUnits: bigIntToDecimal(netUnits),
        feeBpsQuoted: input.feeBps,
        payoutMethod: input.payoutMethod,
        beneficiaryAddress: input.beneficiaryAddress,
        description: input.description,
        createdById: input.createdById ?? (ctx.actor.kind === 'user' ? ctx.actor.userId : null),
        expiresAt,
      },
    });
    await tx.paymentEvent.create({
      data: {
        paymentId: payment.id,
        fromStatus: null,
        toStatus: input.initialStatus,
        source: eventSourceFor(ctx.actor),
        data: toJsonSafe({
          created: true,
          public: ctx.actor.kind === 'public',
        }) as Prisma.InputJsonValue,
      },
    });
    if (ctx.actor.kind === 'user' || ctx.actor.kind === 'admin') {
      await writeAudit(tx, {
        organizationId: input.organizationId,
        actor: ctx.actor,
        action: 'payment.create',
        targetType: 'Payment',
        targetId: payment.id,
        metadata: { kind: input.kind },
      });
    }
    return payment;
  });
}

export interface MirrorInput {
  original: Payment;
  receiverOrganizationId: string;
  event: SettlementEvent;
}

/**
 * The receiver-side MIRROR of a settled TRANSFER or INTERNAL_TRANSFER (approved 24 Nov 2026), so the
 * transfer shows in the receiving organization's activity. Created already COMPLETED, in the same
 * transaction as the sender's settlement. `ref = keccak256(abi.encode(ref, "mirror"))`, `mirrorOfId` links it.
 */
export async function createMirrorPayment(tx: DbClient, input: MirrorInput): Promise<Payment> {
  const { original, event } = input;
  const mirror = await tx.payment.create({
    data: {
      organizationId: input.receiverOrganizationId,
      direction: 'IN',
      kind: original.kind,
      status: 'COMPLETED',
      mirrorOfId: original.id,
      ref: mirrorRef(original.ref),
      chainId: original.chainId,
      tokenAddress: original.tokenAddress,
      tokenSymbol: original.tokenSymbol,
      tokenDecimals: original.tokenDecimals,
      quotedAmountUnits: bigIntToDecimal(event.amount), // a mirror is never quoted: it is what arrived
      amountUnits: bigIntToDecimal(event.amount),
      feeUnits: bigIntToDecimal(0n),
      netUnits: bigIntToDecimal(event.amount),
      feeBpsQuoted: 0,
      beneficiaryAddress: event.to,
      payerAddress: event.from,
      txHash: event.txHash,
      blockNumber: event.blockNumber,
      logIndex: event.logIndex,
      description: original.description,
      settledAt: event.blockTime,
      completedAt: event.blockTime,
    },
  });
  await tx.paymentEvent.create({
    data: {
      paymentId: mirror.id,
      fromStatus: null,
      toStatus: 'COMPLETED',
      source: 'INDEXER',
      reason: 'mirror of a transfer received',
      data: toJsonSafe({
        mirrorOf: original.id,
        senderOrganizationId: original.organizationId,
      }) as Prisma.InputJsonValue,
    },
  });
  return mirror;
}

/**
 * Creates MANY payments of one organization at once (the lines of a batch), each already AWAITING_FUNDING with its
 * first PaymentEvent, in the caller's transaction. A set of `createMany` calls instead of one transaction per line:
 * a 200-line batch is a handful of queries, not hundreds of round trips. The same rules as `createPayment` apply
 * to every input; one bad input refuses all of them.
 */
export async function createPaymentsBulk(
  ctx: Ctx,
  inputs: readonly CreatePaymentInput[],
): Promise<Payment[]> {
  if (inputs.length === 0) return [];
  requireVerifiedEmail(ctx);
  const organizationId = inputs[0]?.organizationId;
  for (const input of inputs) {
    if (input.direction !== 'OUT' || !OUT_KINDS.includes(input.kind))
      throw new ValidationError('A bulk create is for outgoing payments only');
    if (input.initialStatus !== 'AWAITING_FUNDING')
      throw new ValidationError('Bulk-created payments start as AWAITING_FUNDING');
    if (input.organizationId !== organizationId)
      throw new ValidationError('A bulk create is for one organization');
    if (input.amountUnits <= 0n) throw new ValidationError('amount must be greater than 0');
    if (!input.beneficiaryAddress) throw new ValidationError('beneficiaryAddress is required');
  }
  if ((ctx.actor.kind === 'user' || ctx.actor.kind === 'public') && ctx.orgId !== organizationId) {
    throw new NotFoundError('Organization not found');
  }

  const now = ctx.clock.now();
  const expiresAt = new Date(now.getTime() + 24 * HOUR);
  return runInTransaction(ctx.db, async (tx) => {
    const created = await tx.payment.createManyAndReturn({
      data: inputs.map((input) => {
        const { feeUnits, netUnits } = quoteFee(input.direction, input.amountUnits, input.feeBps);
        return {
          organizationId: input.organizationId,
          direction: input.direction,
          kind: input.kind,
          status: input.initialStatus,
          recipientId: input.recipientId,
          batchId: input.batchId,
          ref: input.ref ?? newRef(),
          chainId: input.chainId,
          tokenAddress: input.tokenAddress,
          tokenSymbol: input.tokenSymbol,
          tokenDecimals: input.tokenDecimals,
          quotedAmountUnits: bigIntToDecimal(input.amountUnits),
          amountUnits: bigIntToDecimal(input.amountUnits),
          feeUnits: bigIntToDecimal(feeUnits),
          netUnits: bigIntToDecimal(netUnits),
          feeBpsQuoted: input.feeBps,
          payoutMethod: input.payoutMethod,
          beneficiaryAddress: input.beneficiaryAddress,
          description: input.description,
          createdById: input.createdById ?? (ctx.actor.kind === 'user' ? ctx.actor.userId : null),
          expiresAt: input.expiresAt ?? expiresAt,
        };
      }),
    });
    await tx.paymentEvent.createMany({
      data: created.map((payment) => ({
        paymentId: payment.id,
        fromStatus: null,
        toStatus: 'AWAITING_FUNDING' as const,
        source: eventSourceFor(ctx.actor),
        data: toJsonSafe({ created: true, bulk: true }) as Prisma.InputJsonValue,
      })),
    });
    return created;
  });
}
