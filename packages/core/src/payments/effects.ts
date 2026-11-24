import type { Payment, PaymentStatus, Prisma } from '@tidewire/db';
import type { Ctx } from '../context';
import { settlePayment } from './settle';
import { MISMATCH_SEEN } from './transitions';
import type { SettlementEvent, Trigger, TransitionPayload } from './types';

/** What a transition does besides changing the status (inside the same database transaction). */
export interface EffectInput {
  tx: Prisma.TransactionClient;
  ctx: Ctx;
  payment: Payment;
  payload: TransitionPayload;
  to: PaymentStatus;
  now: Date;
  /** Set by a guard (adminAccept resolves the stored ChainEvent there). */
  scratch: { event?: SettlementEvent; mismatchSeen?: boolean };
}

export interface EffectResult {
  patch: Prisma.PaymentUncheckedUpdateInput;
  data: Record<string, unknown>;
  reason?: string;
  /** After settling, wallet delivery completes immediately, in the same transaction (§3.2). */
  completeAfter?: boolean;
}

const HOUR = 3_600_000;
const summarize = (diffs: TransitionPayload['diffs']) =>
  (diffs ?? []).map((d) => `${d.field}: expected ${d.expected}, got ${d.actual}`).join('; ');

export async function runEffect(trigger: Trigger, i: EffectInput): Promise<EffectResult> {
  const { tx, ctx, payment, payload, to, now } = i;
  switch (trigger) {
    case 'submit': {
      if (to === 'PENDING_APPROVAL') {
        await tx.approval.create({
          data: {
            organizationId: payment.organizationId,
            paymentId: payment.id,
            requestedById:
              payment.createdById ?? (ctx.actor.kind === 'user' ? ctx.actor.userId : 'unknown'),
          },
        });
        return { patch: {}, data: { approvalRequested: true } };
      }
      return {
        patch:
          payment.direction === 'OUT' ? { expiresAt: new Date(now.getTime() + 24 * HOUR) } : {},
        data: {},
      };
    }

    case 'approve':
    case 'reject': {
      const actorId = ctx.actor.kind === 'user' ? ctx.actor.userId : null;
      await tx.approval.updateMany({
        where: { paymentId: payment.id, decision: 'PENDING' },
        data: {
          decision: trigger === 'approve' ? 'APPROVED' : 'REJECTED',
          decidedById: actorId,
          decidedAt: now,
          comment: payload.comment ?? null,
        },
      });
      return {
        patch:
          trigger === 'approve' && payment.direction === 'OUT'
            ? { expiresAt: new Date(now.getTime() + 24 * HOUR) }
            : {},
        data: { decidedBy: actorId },
        reason: payload.comment,
      };
    }

    case 'cancel':
      return { patch: {}, data: {}, reason: payload.reason };

    case 'reportTx': {
      // Re-verified by the reconciler: "something was submitted" is all the server believes (§4.3).
      await ctx.jobs.enqueue(tx, {
        name: 'reconcile-payment',
        data: { paymentId: payment.id },
        singletonKey: `reconcile:${payment.id}`,
        startAfterSeconds: 60,
      });
      return {
        patch: { txHash: payload.txHash, submittedAt: now },
        data: { txHash: payload.txHash },
      };
    }

    case 'expire':
      if (to === 'UNDER_REVIEW') {
        // Ended with mismatched transfers seen and no matching one: not a plain expiry.
        return {
          patch: {
            failureCode: 'settlement_mismatch',
            failureMessage:
              'The payment expired, but transfers that did not match it were received (see the events)',
          },
          data: { failureCode: 'settlement_mismatch', endedBy: 'expire' },
          reason: 'expired_with_mismatches',
        };
      }
      return { patch: { failureCode: 'intent_expired' }, data: {}, reason: 'intent expired' };

    case 'txFailed':
      if (to === 'UNDER_REVIEW') {
        return {
          patch: {
            failureCode: 'settlement_mismatch',
            failureMessage: `The reported transaction failed (${payload.reason}), but transfers that did not match this payment were received (see the events)`,
          },
          data: {
            failureCode: 'settlement_mismatch',
            endedBy: 'txFailed',
            txFailure: payload.reason,
          },
          reason: 'tx_failed_with_mismatches',
        };
      }
      return {
        patch: {
          failureCode: payload.reason,
          failureMessage:
            payload.reason === 'reverted'
              ? 'The transaction reverted on chain'
              : 'The transaction was not found on chain',
        },
        data: {},
        reason: payload.reason,
      };

    case 'complete':
    case 'providerCompleted':
      return { patch: { completedAt: now }, data: {} };

    case 'chainSettled': {
      const event = payload.event as SettlementEvent;
      const settled = await settlePayment(tx, payment, event);
      return { patch: settled.patch, data: settled.data, completeAfter: true };
    }

    case 'mismatchSeen': {
      // Recorded only: the payment keeps its status and its fields (no failureCode either), so it can
      // still be paid correctly. The PaymentEvent carries the event and the diffs.
      const code = payload.failureCode ?? 'settlement_mismatch';
      return {
        patch: {},
        data: { event: payload.event, diffs: payload.diffs ?? [], failureCode: code },
        reason: MISMATCH_SEEN,
      };
    }

    case 'settlementBlocked':
    case 'lateSettlement': {
      const late = trigger === 'lateSettlement';
      const code = late ? 'late_settlement' : (payload.failureCode ?? 'settlement_blocked');
      return {
        patch: {
          failureCode: code,
          failureMessage:
            summarize(payload.diffs) ||
            (late
              ? 'Money arrived after the payment had already ended'
              : `A matching transfer arrived but could not be settled (${code})`),
        },
        data: { event: payload.event, diffs: payload.diffs ?? [], failureCode: code },
        reason: code,
      };
    }

    case 'adminAccept': {
      const event = i.scratch.event as SettlementEvent;
      const settled = await settlePayment(tx, payment, event);
      return {
        patch: { ...settled.patch, failureCode: null, failureMessage: null },
        data: { ...settled.data, acceptedEvent: event, resolution: 'accept_as_settled' },
        reason: payload.reason,
        completeAfter: true,
      };
    }

    case 'adminMarkFailed':
      return {
        patch: { failureCode: 'admin_marked_failed', failureMessage: payload.reason },
        data: { resolution: 'mark_failed' },
        reason: payload.reason,
      };

    case 'providerInitiated':
      return { patch: {}, data: {} };

    case 'providerFailed':
      return { patch: { failureCode: 'provider_failed' }, data: {} };
  }
}
