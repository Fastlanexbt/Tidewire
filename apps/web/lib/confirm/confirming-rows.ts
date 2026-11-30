import type { ConfirmProgress } from './describe';

/**
 * The logic of "keep an eye on the rows that say Confirming on QIE", with no React and no fetch inside, so it is unit-tested.
 * The hook in use-confirming-entries.ts only adds timers and state around these.
 */

/** At most this many rows are looked at per round (each look is one request that reads the chain). */
export const MAX_PER_ROUND = 5;

export interface WatchedRow {
  key: string;
  type: string;
  status: string;
  txHash: string | null;
  failureCode?: string | null;
}

export interface ConfirmedPayment {
  progress: ConfirmProgress;
  payment: { status: string; txHash: string | null; failureCode?: string | null };
}

export const paymentIdOf = (key: string): string | null =>
  key.startsWith('payment:') ? key.slice('payment:'.length) : null;

/** The rows that still wait for the chain: a payment in SETTLING ("Confirming on QIE"). Requests and finished rows never. */
export const confirmingKeys = (rows: readonly WatchedRow[]): string[] =>
  rows
    .filter((e) => e.type !== 'REQUEST' && e.status === 'SETTLING' && paymentIdOf(e.key) !== null)
    .map((e) => e.key);

/** Asks about up to MAX_PER_ROUND rows at once. A failed question is dropped (the next round asks again). */
export async function askAboutRows(
  keys: readonly string[],
  post: (paymentId: string) => Promise<ConfirmedPayment>,
): Promise<Array<readonly [string, ConfirmedPayment]>> {
  const answers = await Promise.all(
    keys.slice(0, MAX_PER_ROUND).map(async (key) => {
      const id = paymentIdOf(key);
      if (!id) return null;
      try {
        return [key, await post(id)] as const;
      } catch {
        return null;
      }
    }),
  );
  return answers.filter((a): a is NonNullable<typeof a> => a !== null);
}

/** Writes the server's answers into the rows (status and Transaction ID only); every other row is returned as it was. */
export function mergeAnswers<T extends WatchedRow>(
  rows: readonly T[],
  answered: ReadonlyArray<readonly [string, ConfirmedPayment]>,
): T[] {
  const byKey = new Map(answered);
  return rows.map((row) => {
    const r = byKey.get(row.key);
    return r
      ? {
          ...row,
          status: r.payment.status,
          txHash: r.payment.txHash ?? row.txHash,
          // A payment that just failed carries its reason (the row says it in words without a reload).
          ...(r.payment.failureCode !== undefined ? { failureCode: r.payment.failureCode } : {}),
        }
      : row;
  });
}

/** Seconds between the questions of one screen: every 2 s, then every 5 s once it has been over 2 minutes. */
export function pollDelayMs(elapsedMs: number): number {
  return elapsedMs >= 120_000 ? 5_000 : 2_000;
}
