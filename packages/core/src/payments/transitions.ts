import type { Payment, PaymentStatus } from '@tidewire/db';
import { decimalToBigInt } from '@tidewire/db';
import { approvalDenial } from '../authz';
import type { ActorKind, Ctx } from '../context';
import { loadChainEventForRef } from './admin-event';
import { findReceiverOrg } from './receiver';
import { isBytes32 } from './ref';
import type { SettlementEvent, Trigger, TransitionPayload } from './types';

/**
 * The payment state machine as DATA (PAYMENT_ENGINE.md §3.1). One row per allowed transition; the engine in
 * state-machine.ts looks rows up, so there are no scattered `if (status === ...)` checks. Every row names
 * the actors allowed to trigger it, and may carry a guard that returns true or a failure code.
 */

export interface OrgFacts {
  approvalThresholdUnits: bigint | null;
  memberCount: number;
}

export interface GuardInput {
  payment: Payment;
  payload: TransitionPayload;
  ctx: Ctx;
  now: Date;
  /** The database handle of the running transaction (for guards that need a lookup). */
  tx: Ctx['db'];
  org: () => Promise<OrgFacts>;
  /** Guards may leave a resolved value here for the transition's effect (for example the accepted event). */
  scratch: { event?: SettlementEvent; mismatchSeen?: boolean };
}

export type GuardResult = true | string;

export interface TransitionDef {
  trigger: Trigger;
  from: readonly PaymentStatus[];
  to: PaymentStatus;
  /** Actor kinds allowed to trigger it (PUBLIC = a payer on a public checkout page). */
  sources: readonly ActorKind[];
  guard?: (g: GuardInput) => GuardResult | Promise<GuardResult>;
}

const WALLET_DELIVERY = new Set<string | null>([null, 'WALLET']);

const reasonOk = (reason: string | undefined): reason is string =>
  typeof reason === 'string' && reason.trim().length >= 3;

/** OUT payments at or above the org threshold need a second approver, unless the org has a single member. */
async function needsApproval(g: GuardInput): Promise<boolean> {
  if (g.payment.direction !== 'OUT') return false;
  const org = await g.org();
  if (org.approvalThresholdUnits === null || org.memberCount <= 1) return false;
  return decimalToBigInt(g.payment.amountUnits) >= org.approvalThresholdUnits;
}

const approverGuard = (g: GuardInput): GuardResult =>
  approvalDenial(g.ctx.actor, g.payment.createdById) ?? true;

function eventGuard(g: GuardInput): GuardResult {
  const event = g.payload.event;
  if (!event) return 'missing_event';
  if (event.ref.toLowerCase() !== g.payment.ref.toLowerCase()) return 'ref_mismatch';
  return true;
}

/** INTERNAL_TRANSFER settlement needs exactly one receiving organization (resolved by wallet). */
async function internalReceiverOk(g: GuardInput): Promise<GuardResult> {
  if (g.payment.kind !== 'INTERNAL_TRANSFER') return true;
  const receiver = await findReceiverOrg(
    g.tx,
    g.payment.chainId,
    g.payment.beneficiaryAddress,
    g.payment.organizationId,
  );
  return receiver.kind === 'found' ? true : 'internal_receiver_not_found';
}

async function internalReceiverGuard(g: GuardInput): Promise<GuardResult> {
  const base = eventGuard(g);
  return base === true ? internalReceiverOk(g) : base;
}

/**
 * True when a mismatched event was recorded for this payment (`mismatchSeen`) and it is still unmatched.
 * It decides where an ending payment goes: EXPIRED/FAILED normally, UNDER_REVIEW when money arrived that
 * did not match (PAYMENT_ENGINE.md §3.3).
 */
async function hasMismatchSeen(g: GuardInput): Promise<boolean> {
  g.scratch.mismatchSeen ??=
    (await g.tx.paymentEvent.findFirst({
      where: { paymentId: g.payment.id, reason: MISMATCH_SEEN },
      select: { id: true },
    })) !== null;
  return g.scratch.mismatchSeen;
}

/** The PaymentEvent.reason of a recorded-but-ignored mismatched event. */
export const MISMATCH_SEEN = 'mismatch_seen';

const expiryOk = (g: GuardInput): GuardResult =>
  g.payment.expiresAt !== null && g.now.getTime() > g.payment.expiresAt.getTime()
    ? true
    : 'not_expired';

const txFailureReasonOk = (g: GuardInput): GuardResult =>
  g.payload.reason === 'reverted' || g.payload.reason === 'tx_not_found' ? true : 'bad_reason';

/** `clean` rows apply when no mismatch was seen, `review` rows when one was. Exactly one can pass. */
const unlessMismatched =
  (check: (g: GuardInput) => GuardResult) =>
  async (g: GuardInput): Promise<GuardResult> => {
    const base = check(g);
    if (base !== true) return base;
    return (await hasMismatchSeen(g)) ? 'mismatches_seen' : true;
  };
const ifMismatched =
  (check: (g: GuardInput) => GuardResult) =>
  async (g: GuardInput): Promise<GuardResult> => {
    const base = check(g);
    if (base !== true) return base;
    return (await hasMismatchSeen(g)) ? true : 'no_mismatches_seen';
  };

/**
 * accept_as_settled: needs a written reason and a stored ChainEvent for this payment's ref. Only an AMOUNT
 * difference may be accepted: if the token or the receiving wallet differs, the money did not go where the
 * ledger would claim, so the admin can only mark it failed.
 */
async function adminAcceptGuard(g: GuardInput): Promise<GuardResult> {
  if (!reasonOk(g.payload.reason)) return 'reason_required';
  const event = await loadChainEventForRef(g.tx, g.payment.ref, g.payload.chainEventId);
  if (typeof event === 'string') return event;
  if (event.chainId !== g.payment.chainId) return 'event_chain_mismatch';
  if (event.token.toLowerCase() !== g.payment.tokenAddress.toLowerCase())
    return 'event_token_mismatch';
  if (event.to.toLowerCase() !== g.payment.beneficiaryAddress.toLowerCase())
    return 'event_beneficiary_mismatch';
  // An internal transfer must still land with exactly one receiving organization, or the consolidated
  // books would only ever see the sending half.
  const receiver = await internalReceiverOk(g);
  if (receiver !== true) return receiver;
  g.scratch.event = event;
  return true;
}

export const TRANSITIONS: readonly TransitionDef[] = [
  // ── creation and approval ──────────────────────────────────────────────────────────────────────
  {
    trigger: 'submit',
    from: ['DRAFT'],
    to: 'PENDING_APPROVAL',
    sources: ['user'],
    guard: async (g) => ((await needsApproval(g)) ? true : 'approval_not_required'),
  },
  {
    trigger: 'submit',
    from: ['DRAFT'],
    to: 'AWAITING_FUNDING',
    sources: ['user'],
    guard: async (g) => ((await needsApproval(g)) ? 'approval_required' : true),
  },
  {
    trigger: 'approve',
    from: ['PENDING_APPROVAL'],
    to: 'AWAITING_FUNDING',
    sources: ['user'],
    guard: approverGuard,
  },
  {
    trigger: 'reject',
    from: ['PENDING_APPROVAL'],
    to: 'CANCELLED',
    sources: ['user'],
    guard: approverGuard,
  },
  {
    trigger: 'cancel',
    from: ['DRAFT', 'PENDING_APPROVAL', 'AWAITING_FUNDING'],
    to: 'CANCELLED',
    sources: ['user'],
  },

  // ── funding ────────────────────────────────────────────────────────────────────────────────────
  {
    trigger: 'reportTx',
    from: ['AWAITING_FUNDING'],
    to: 'SETTLING',
    sources: ['user', 'public'],
    guard: (g) => {
      if (!g.payload.txHash || !isBytes32(g.payload.txHash)) return 'bad_tx_hash';
      if (g.payment.txHash !== null) return 'tx_already_set';
      // On a public checkout the ref is the bearer secret that proves the caller is the payer.
      if (
        g.ctx.actor.kind === 'public' &&
        g.payload.ref?.toLowerCase() !== g.payment.ref.toLowerCase()
      )
        return 'bad_ref';
      return true;
    },
  },
  {
    trigger: 'expire',
    from: ['AWAITING_FUNDING'],
    to: 'EXPIRED',
    sources: ['system'],
    guard: unlessMismatched(expiryOk),
  },
  // Expired, but money that did NOT match arrived meanwhile: a human must look at it.
  {
    trigger: 'expire',
    from: ['AWAITING_FUNDING'],
    to: 'UNDER_REVIEW',
    sources: ['system'],
    guard: ifMismatched(expiryOk),
  },

  // ── settlement (only the indexer, a verified provider, or an admin can say money moved) ─────────
  {
    trigger: 'chainSettled',
    from: ['AWAITING_FUNDING', 'SETTLING'],
    to: 'SETTLED_ON_CHAIN',
    sources: ['indexer'],
    guard: internalReceiverGuard,
  },
  {
    trigger: 'txFailed',
    from: ['SETTLING'],
    to: 'FAILED',
    sources: ['reconciler'],
    guard: unlessMismatched(txFailureReasonOk),
  },
  // The reported transaction failed, but a mismatched transfer was seen for this ref: review, don't fail.
  {
    trigger: 'txFailed',
    from: ['SETTLING'],
    to: 'UNDER_REVIEW',
    sources: ['reconciler'],
    guard: ifMismatched(txFailureReasonOk),
  },
  {
    trigger: 'complete',
    from: ['SETTLED_ON_CHAIN'],
    to: 'COMPLETED',
    sources: ['system'],
    // Wallet delivery completes immediately. A fiat payout NEVER completes from a chain event (§3.2).
    guard: (g) => (WALLET_DELIVERY.has(g.payment.payoutMethod) ? true : 'not_wallet_delivery'),
  },

  // ── exceptions ─────────────────────────────────────────────────────────────────────────────────
  // A mismatched event (wrong amount, token, wallet or sender) is RECORDED but never changes the status: if
  // it did, anyone who knows a ref could freeze a payment by sending 1 unit with it (dust griefing). The
  // payment stays payable, a later matching event settles it, and only if it ends (expire / reconciler)
  // with mismatches and no match does it go to UNDER_REVIEW (see the `expire` and `txFailed` rows).
  {
    trigger: 'mismatchSeen',
    from: ['AWAITING_FUNDING'],
    to: 'AWAITING_FUNDING',
    sources: ['indexer'],
    guard: eventGuard,
  },
  {
    trigger: 'mismatchSeen',
    from: ['SETTLING'],
    to: 'SETTLING',
    sources: ['indexer'],
    guard: eventGuard,
  },
  // A MATCHING event that cannot be settled (an INTERNAL_TRANSFER without exactly one receiving org). The
  // money has moved on chain, so this must not throw or be retried: hold it for an admin.
  {
    trigger: 'settlementBlocked',
    from: ['AWAITING_FUNDING', 'SETTLING'],
    to: 'UNDER_REVIEW',
    sources: ['indexer'],
    guard: eventGuard,
  },
  {
    trigger: 'lateSettlement',
    from: ['EXPIRED', 'FAILED', 'CANCELLED'],
    to: 'UNDER_REVIEW',
    sources: ['indexer'],
    guard: eventGuard,
  },
  {
    trigger: 'adminAccept',
    from: ['UNDER_REVIEW'],
    to: 'SETTLED_ON_CHAIN',
    sources: ['admin'],
    guard: adminAcceptGuard,
  },
  {
    trigger: 'adminMarkFailed',
    from: ['UNDER_REVIEW'],
    to: 'FAILED',
    sources: ['admin'],
    guard: (g) => (reasonOk(g.payload.reason) ? true : 'reason_required'),
  },

  // ── H2 only (fiat delivery); present in the table, never produced in H0 ─────────────────────────
  {
    trigger: 'providerInitiated',
    from: ['SETTLED_ON_CHAIN'],
    to: 'PAYOUT_PROCESSING',
    sources: ['provider'],
  },
  {
    trigger: 'providerCompleted',
    from: ['PAYOUT_PROCESSING'],
    to: 'COMPLETED',
    sources: ['provider'],
  },
  { trigger: 'providerFailed', from: ['PAYOUT_PROCESSING'], to: 'FAILED', sources: ['provider'] },
];

/** Rows that match a trigger from a given status (before actor and guard checks). */
export function candidatesFor(trigger: Trigger, from: PaymentStatus): TransitionDef[] {
  return TRANSITIONS.filter((t) => t.trigger === trigger && t.from.includes(from));
}

/** Every status a trigger could ever be applied from (used by tests and docs). */
export function statusesFor(trigger: Trigger): PaymentStatus[] {
  return [...new Set(TRANSITIONS.filter((t) => t.trigger === trigger).flatMap((t) => [...t.from]))];
}
