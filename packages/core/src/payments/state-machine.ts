import type { Payment, PaymentStatus, Prisma } from '@tidewire/db';
import { decimalToBigInt } from '@tidewire/db';
import { writeAudit } from '../audit';
import type { Ctx } from '../context';
import { InvalidTransitionError, NotFoundError } from '../errors';
import { runEffect } from './effects';
import { MISMATCH_SEEN, candidatesFor } from './transitions';
import type { GuardInput, OrgFacts, TransitionDef } from './transitions';
import { eventSourceFor, runInTransaction } from './tx';
import { toJsonSafe } from './types';
import type { SettlementEvent, Trigger, TransitionPayload } from './types';

/**
 * THE ENGINE. Every payment status change goes through `transition()` (CLAUDE.md rule 6): there are no
 * direct `status:` updates anywhere else (a test enforces it). Each transition:
 *   1. runs in ONE database transaction holding `SELECT ... FOR UPDATE` on the payment row,
 *   2. checks the (status, trigger) pair against the table in transitions.ts, then actor and guard,
 *   3. applies the trigger's effects (ledger, parents, mirror) and updates the payment,
 *   4. appends a PaymentEvent, and an AuditLog row for signed-in and admin actors,
 *   5. enqueues the notification job in the SAME transaction (outbox).
 * Wallet delivery then chains `complete` in the same transaction.
 */

export interface TransitionResult {
  payment: Payment;
  from: PaymentStatus;
  /** The final status (COMPLETED when a settlement chained into completion). */
  to: PaymentStatus;
  /** Every status entered, in order. */
  path: PaymentStatus[];
  /** True for an idempotent replay of an already-applied chainSettled: nothing changed. */
  noop: boolean;
}

export async function transition(
  ctx: Ctx,
  paymentId: string,
  trigger: Trigger,
  payload: TransitionPayload = {},
): Promise<TransitionResult> {
  return runInTransaction(ctx.db, async (tx) => {
    // Serialize every change to this payment (two parallel chainSettled calls queue here).
    await tx.$queryRaw`SELECT id FROM "Payment" WHERE id = ${paymentId} FOR UPDATE`;
    return applyTransition(tx, ctx, paymentId, trigger, payload, undefined);
  });
}

const sameEvent = (p: Payment, e: SettlementEvent | undefined): boolean =>
  e !== undefined &&
  p.txHash !== null &&
  p.logIndex !== null &&
  p.txHash.toLowerCase() === e.txHash.toLowerCase() &&
  p.logIndex === e.logIndex;

/** True when a `mismatch_seen` PaymentEvent already exists for this exact chain event (txHash + logIndex). */
async function alreadyRecorded(
  tx: Prisma.TransactionClient,
  paymentId: string,
  event: SettlementEvent,
): Promise<boolean> {
  const found = await tx.paymentEvent.findFirst({
    where: {
      paymentId,
      reason: MISMATCH_SEEN,
      AND: [
        { data: { path: ['event', 'txHash'], equals: event.txHash } },
        { data: { path: ['event', 'logIndex'], equals: event.logIndex } },
      ],
    },
    select: { id: true },
  });
  return found !== null;
}

async function applyTransition(
  tx: Prisma.TransactionClient,
  ctx: Ctx,
  paymentId: string,
  trigger: Trigger,
  payload: TransitionPayload,
  /** The row just written by the previous step of the same transaction (saves a query on chained steps). */
  preloaded: Payment | undefined,
): Promise<TransitionResult> {
  const payment = preloaded ?? (await tx.payment.findUnique({ where: { id: paymentId } }));
  if (!payment) throw new NotFoundError('Payment not found');

  // Tenant isolation: a user or public checkout can only touch its own organization's payments (404, not 403).
  if (
    (ctx.actor.kind === 'user' || ctx.actor.kind === 'public') &&
    ctx.orgId !== payment.organizationId
  ) {
    throw new NotFoundError('Payment not found');
  }

  // The one exception to "unknown pair throws": replaying an already-applied settlement is a no-op.
  if (
    trigger === 'chainSettled' &&
    (payment.status === 'SETTLED_ON_CHAIN' || payment.status === 'COMPLETED') &&
    sameEvent(payment, payload.event)
  ) {
    return { payment, from: payment.status, to: payment.status, path: [], noop: true };
  }
  // Likewise replaying an already-recorded mismatched event adds nothing (one "mismatch_seen" per event).
  if (
    trigger === 'mismatchSeen' &&
    payload.event &&
    (await alreadyRecorded(tx, payment.id, payload.event))
  ) {
    return { payment, from: payment.status, to: payment.status, path: [], noop: true };
  }

  const rows = candidatesFor(trigger, payment.status);
  if (rows.length === 0) {
    throw new InvalidTransitionError(`Cannot apply "${trigger}" to a ${payment.status} payment`, {
      trigger,
      status: payment.status,
    });
  }
  const permitted = rows.filter((r) => r.sources.includes(ctx.actor.kind));
  if (permitted.length === 0) {
    throw new InvalidTransitionError(`The ${ctx.actor.kind} actor cannot trigger "${trigger}"`, {
      trigger,
      actor: ctx.actor.kind,
    });
  }

  const now = ctx.clock.now();
  let orgFacts: OrgFacts | undefined;
  const guardInput: GuardInput = {
    payment,
    payload,
    ctx,
    now,
    tx,
    scratch: {},
    org: async () => {
      if (!orgFacts) {
        const org = await tx.organization.findUniqueOrThrow({
          where: { id: payment.organizationId },
          select: { approvalThresholdUnits: true, _count: { select: { memberships: true } } },
        });
        orgFacts = {
          approvalThresholdUnits:
            org.approvalThresholdUnits === null
              ? null
              : decimalToBigInt(org.approvalThresholdUnits),
          memberCount: org._count.memberships,
        };
      }
      return orgFacts;
    },
  };

  let chosen: TransitionDef | undefined;
  let firstFailure: string | undefined;
  for (const row of permitted) {
    const result = row.guard ? await row.guard(guardInput) : true;
    if (result === true) {
      chosen = row;
      break;
    }
    firstFailure ??= result;
  }
  if (!chosen) {
    throw new InvalidTransitionError(`"${trigger}" was refused: ${firstFailure}`, {
      trigger,
      status: payment.status,
      code: firstFailure,
    });
  }

  const effect = await runEffect(trigger, {
    tx,
    ctx,
    payment,
    payload,
    to: chosen.to,
    now,
    scratch: guardInput.scratch,
  });
  const updated = await tx.payment.update({
    where: { id: paymentId },
    data: { status: chosen.to, ...effect.patch },
  });

  await tx.paymentEvent.create({
    data: {
      paymentId,
      fromStatus: payment.status,
      toStatus: chosen.to,
      reason: effect.reason ?? payload.reason ?? null,
      source: eventSourceFor(ctx.actor),
      data: toJsonSafe({
        trigger,
        public: ctx.actor.kind === 'public',
        ...effect.data,
      }) as Prisma.InputJsonValue,
    },
  });
  if (ctx.actor.kind === 'user' || ctx.actor.kind === 'admin') {
    await writeAudit(tx, {
      organizationId: payment.organizationId,
      actor: ctx.actor,
      action: `payment.${trigger}`,
      targetType: 'Payment',
      targetId: paymentId,
      metadata: toJsonSafe({
        from: payment.status,
        to: chosen.to,
        reason: effect.reason ?? payload.reason,
        ...effect.data,
      }) as Record<string, unknown>,
    });
  }
  await ctx.jobs.enqueue(tx, {
    name: 'notify',
    data: {
      kind: 'payment.status',
      paymentId,
      organizationId: payment.organizationId,
      from: payment.status,
      to: chosen.to,
      trigger,
    },
    // A transition that does not change the status (mismatchSeen) is keyed by the event, so each stray
    // transfer notifies once and repeated sightings of the same event do not.
    singletonKey:
      chosen.to === payment.status && payload.event
        ? `payment:${paymentId}:${trigger}:${payload.event.txHash}:${payload.event.logIndex}`
        : `payment:${paymentId}:${chosen.to}`,
  });

  if (
    effect.completeAfter &&
    (updated.payoutMethod === null || updated.payoutMethod === 'WALLET')
  ) {
    // Wallet delivery: the tokens landing IS final delivery, so complete in the same transaction.
    const done = await applyTransition(
      tx,
      { ...ctx, actor: { kind: 'system' } },
      paymentId,
      'complete',
      {},
      updated,
    );
    return {
      payment: done.payment,
      from: payment.status,
      to: done.to,
      path: [chosen.to, ...done.path],
      noop: false,
    };
  }
  return { payment: updated, from: payment.status, to: chosen.to, path: [chosen.to], noop: false };
}
