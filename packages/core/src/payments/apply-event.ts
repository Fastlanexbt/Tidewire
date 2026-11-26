import type { DbClient, Payment, Prisma } from '@tidewire/db';
import { decimalToBigInt } from '@tidewire/db';
import type { Ctx } from '../context';
import { InvalidTransitionError } from '../errors';
import { recordChainEvent } from './chain-event';
import { applyBatchSettled } from './parents';
import { evaluateSettlement } from './matching';
import type { MatchOutcome } from './matching';
import { transition } from './state-machine';
import type { TransitionResult } from './state-machine';
import type { Diff, RouterEvent, SettlementEvent } from './types';

/**
 * THE ENTRY POINT FOR A ROUTER EVENT (the indexer, M6, calls this and nothing else). It records the
 * `ChainEvent`, finds the payment by `ref`, decides what the event means, and applies it through the state
 * machine. It never throws for something an event can legitimately mean and never needs a retry for it:
 *
 *   exact match                              → chainSettled (settles; the payment completes for wallet delivery)
 *   matching, but cannot be settled          → settlementBlocked → UNDER_REVIEW  (INTERNAL_TRANSFER with no single
 *                                              receiving organization; the money has moved, so a human decides)
 *   differs (amount, token, wallet, sender)  → mismatchSeen: RECORDED, status UNCHANGED. A stray transfer cannot
 *                                              freeze a payment (dust griefing); a later matching event settles it
 *                                              normally. Money that reached the merchant's wallet is logged as an
 *                                              UnmatchedIncoming row. If the payment ends with mismatches and no
 *                                              match (expire / reconciler), it goes to UNDER_REVIEW then.
 *   payment already EXPIRED/FAILED/CANCELLED → lateSettlement → UNDER_REVIEW
 *   payment already settled or under review  → recorded only (+ UnmatchedIncoming for the merchant)
 *   same event twice                         → no-op
 *
 * Only the `indexer` actor performs these transitions, whatever `ctx.actor` says.
 */

export type ApplyEventResult =
  | { kind: 'unknown_ref' }
  /** A BatchSettled event: stored; known says whether a Batch with that batchRef exists, outcome what it became. */
  | { kind: 'batch_recorded'; known: boolean; outcome?: 'completed' | 'failed' | 'waiting' }
  | { kind: 'already_applied' }
  | { kind: 'settled'; transition: TransitionResult }
  | { kind: 'held_for_review'; transition: TransitionResult; failureCode: string }
  | {
      kind: 'mismatch_seen';
      transition: TransitionResult;
      diffs: Diff[];
      failureCode: string;
      unmatchedIncomingId: string | null;
    }
  | { kind: 'late_settlement'; transition: TransitionResult; diffs: Diff[] }
  | { kind: 'ignored'; reason: string; unmatchedIncomingId: string | null };

const lower = (s: string): string => s.toLowerCase();
const MAX_ATTEMPTS = 3;

async function senderIsOrgWallet(db: DbClient, payment: Payment, from: string): Promise<boolean> {
  if (payment.direction !== 'OUT') return true;
  const wallet = await db.wallet.findFirst({
    where: {
      organizationId: payment.organizationId,
      chainId: payment.chainId,
      address: { equals: from, mode: 'insensitive' },
      verifiedAt: { not: null },
    },
    select: { id: true },
  });
  return wallet !== null;
}

/**
 * Logs a transfer that reached the merchant's receiving wallet without matching the payment. Only for IN
 * payments, and only when the money really went to the payment's beneficiary (a transfer to some other
 * wallet is not the merchant's money). One row per chain event.
 */
async function logUnmatchedIncoming(
  db: DbClient,
  payment: Payment,
  event: SettlementEvent,
  chainEventId: string,
  reason: string,
  diffs: Diff[],
): Promise<string | null> {
  if (payment.direction !== 'IN' || lower(event.to) !== lower(payment.beneficiaryAddress))
    return null;
  await db.unmatchedIncoming.createMany({
    data: [
      {
        organizationId: payment.organizationId,
        paymentId: payment.id,
        chainEventId,
        ref: payment.ref,
        chainId: event.chainId,
        tokenAddress: event.token,
        fromAddress: event.from,
        toAddress: event.to,
        amountUnits: event.amount.toString(),
        txHash: event.txHash,
        logIndex: event.logIndex,
        reason,
        diffs: diffs as unknown as Prisma.InputJsonValue,
      },
    ],
    skipDuplicates: true,
  });
  const row = await db.unmatchedIncoming.findUnique({
    where: { chainEventId },
    select: { id: true },
  });
  return row?.id ?? null;
}

export async function applyChainEvent(
  ctx: Ctx,
  routerEvent: RouterEvent,
): Promise<ApplyEventResult> {
  const db = ctx.db;
  const indexerCtx: Ctx = { ...ctx, actor: { kind: 'indexer' }, orgId: undefined };
  const { row: chainEvent } = await recordChainEvent(db, routerEvent);
  const finish = async (error: string | null): Promise<void> => {
    await db.chainEvent.update({
      where: { id: chainEvent.id },
      data: { processedAt: ctx.clock.now(), error },
    });
  };

  if (routerEvent.eventName === 'BatchSettled') {
    // The whole batch, not one payment: its lines settle through their own PayoutSettled events (which the indexer
    // applies, in log order, before this one, in the same database transaction). The batch is COMPLETED when every
    // line is; a count that differs from the event FAILS it (PAYMENT_ENGINE.md §3.3).
    const update = await applyBatchSettled(
      db,
      routerEvent.ref,
      BigInt(routerEvent.count),
      routerEvent.blockTime,
      routerEvent.txHash,
    );
    await finish(update.outcome === 'not_found' ? 'unknown_batch' : null);
    return update.outcome === 'not_found'
      ? { kind: 'batch_recorded', known: false }
      : { kind: 'batch_recorded', known: true, outcome: update.outcome };
  }
  const event: SettlementEvent = routerEvent;

  for (let attempt = 1; ; attempt++) {
    const payment = await db.payment.findUnique({ where: { ref: lower(event.ref) } });
    if (!payment) {
      await finish('unknown_ref'); // someone used the router directly: harmless
      return { kind: 'unknown_ref' };
    }
    const outcome: MatchOutcome = evaluateSettlement(
      { ...payment, amount: decimalToBigInt(payment.quotedAmountUnits) },
      event,
      { senderIsOrgWallet: await senderIsOrgWallet(db, payment, event.from) },
    );

    try {
      switch (outcome.kind) {
        case 'settle': {
          try {
            const result = await transition(indexerCtx, payment.id, 'chainSettled', { event });
            await finish(null);
            return result.noop
              ? { kind: 'already_applied' }
              : { kind: 'settled', transition: result };
          } catch (error) {
            if (
              !(error instanceof InvalidTransitionError) ||
              error.detail?.code !== 'internal_receiver_not_found'
            ) {
              throw error;
            }
            // The money moved but the books cannot be written (no single receiving org): hold it for review.
            const failureCode = 'internal_receiver_not_found';
            const result = await transition(indexerCtx, payment.id, 'settlementBlocked', {
              event,
              failureCode,
            });
            await finish(failureCode);
            return { kind: 'held_for_review', transition: result, failureCode };
          }
        }

        case 'mismatch_seen': {
          const result = await transition(indexerCtx, payment.id, 'mismatchSeen', {
            event,
            diffs: outcome.diffs,
            failureCode: outcome.failureCode,
          });
          const unmatchedIncomingId = await logUnmatchedIncoming(
            db,
            payment,
            event,
            chainEvent.id,
            outcome.failureCode,
            outcome.diffs,
          );
          await finish('mismatch_seen');
          return {
            kind: 'mismatch_seen',
            transition: result,
            diffs: outcome.diffs,
            failureCode: outcome.failureCode,
            unmatchedIncomingId,
          };
        }

        case 'late': {
          const result = await transition(indexerCtx, payment.id, 'lateSettlement', {
            event,
            diffs: outcome.diffs,
          });
          await finish('late_settlement');
          return { kind: 'late_settlement', transition: result, diffs: outcome.diffs };
        }

        case 'noop':
          await finish(null);
          return { kind: 'already_applied' };

        case 'ignore': {
          const unmatchedIncomingId =
            outcome.reason === 'not_yet_payable'
              ? null
              : await logUnmatchedIncoming(
                  db,
                  payment,
                  event,
                  chainEvent.id,
                  outcome.reason,
                  outcome.diffs,
                );
          await finish(outcome.reason);
          return { kind: 'ignored', reason: outcome.reason, unmatchedIncomingId };
        }
      }
    } catch (error) {
      // The payment moved on between reading it and applying the event (for example it just expired):
      // look again and decide with the new status. Anything else is a real error.
      if (error instanceof InvalidTransitionError && attempt < MAX_ATTEMPTS) continue;
      throw error;
    }
  }
}
