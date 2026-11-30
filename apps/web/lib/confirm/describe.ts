/**
 * What a screen says while a sent transaction is being confirmed. Pure (no React, no fetch), so every wording is unit-tested.
 * The words follow the PRD glossary ("Confirming on QIE", "Transaction ID") and never claim more than the server said.
 */

/** What POST .../confirm answers in `progress` (the server's own reading of the chain, see packages/core/src/sync/confirm.ts). */
export type ConfirmProgress =
  | { state: 'pending' }
  | { state: 'confirming'; confirmations: number; required: number }
  | { state: 'applied'; events: number }
  | { state: 'reverted' }
  | { state: 'no_router_event' }
  | { state: 'not_sent' }
  | { state: 'settled' };

/** After this long without a receipt the screen says "Still confirming" and offers the explorer link. */
export const STILL_CONFIRMING_AFTER_MS = 120_000;

export type ConfirmPhase = 'confirming' | 'completed' | 'failed' | 'review';

export interface ConfirmView {
  phase: ConfirmPhase;
  headline: string;
  /** A second line: what is being waited for. */
  hint: string | null;
  /** For the progress bar: how many confirmations are in, of how many. Null when there is no receipt yet. */
  step: { done: number; of: number } | null;
  /** True once the 2 minutes passed with no receipt: show the explorer link. */
  slow: boolean;
}

export function describeConfirmation(input: {
  /** The payment's status as the server last said it. */
  status: string;
  progress: ConfirmProgress | null;
  elapsedMs: number;
}): ConfirmView {
  const { status, progress, elapsedMs } = input;
  if (status === 'COMPLETED' || status === 'SETTLED_ON_CHAIN') {
    return {
      phase: 'completed',
      headline: 'Payment completed.',
      hint: null,
      step: null,
      slow: false,
    };
  }
  if (status === 'FAILED' || status === 'CANCELLED' || status === 'EXPIRED') {
    return { phase: 'failed', headline: 'Failed', hint: null, step: null, slow: false };
  }
  if (status === 'UNDER_REVIEW') {
    return { phase: 'review', headline: 'Under review', hint: null, step: null, slow: false };
  }

  if (progress?.state === 'confirming') {
    const done = Math.max(0, Math.min(progress.confirmations, progress.required));
    return {
      phase: 'confirming',
      headline: `Confirming on QIE (${done}/${progress.required})`,
      hint: `Waiting for ${progress.required} confirmations. This takes a few seconds.`,
      step: { done, of: progress.required },
      slow: false,
    };
  }
  if (progress?.state === 'applied') {
    // The server applied the events; the next response carries the new status. Never claim completion from this alone.
    return {
      phase: 'confirming',
      headline: 'Finishing up…',
      hint: null,
      step: null,
      slow: false,
    };
  }
  if (progress?.state === 'no_router_event') {
    return {
      phase: 'confirming',
      headline: 'Confirming on QIE',
      hint: 'The network has the transaction, but this payment is not in it yet. We keep checking.',
      step: null,
      slow: elapsedMs >= STILL_CONFIRMING_AFTER_MS,
    };
  }
  // No receipt yet (pending), or nothing heard from the server yet.
  if (elapsedMs >= STILL_CONFIRMING_AFTER_MS) {
    return {
      phase: 'confirming',
      headline: 'Still confirming. This can take a moment.',
      hint: 'You can leave this page: the payment keeps confirming and shows in your history.',
      step: null,
      slow: true,
    };
  }
  return {
    phase: 'confirming',
    headline: 'Confirming on QIE',
    hint: 'Waiting for the network to include your transaction. This usually takes a few seconds.',
    step: null,
    slow: false,
  };
}

/** True while a status still waits for the chain (the screens poll while this holds, and stop when it does not). */
export const isConfirming = (status: string): boolean => status === 'SETTLING';
