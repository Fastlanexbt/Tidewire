'use client';

import { useEffect, useState } from 'react';
import { usePublicClient } from 'wagmi';
import { pollDelayMs } from './confirming-rows';
import type { ConfirmProgress } from './describe';

export type ChainOutcome = 'pending' | 'success' | 'reverted';

/**
 * For a transaction that has NO payment record on the server (a swap on QIEDEX): watches it on the chain from the browser, the
 * same way the server does for payments. `success` only once the transaction is `required` blocks deep (the same depth the
 * server waits for), `reverted` the moment a failed receipt is seen. The browser's own reading is fine here because nothing is
 * recorded from it: it only decides what this screen says, and the wallet balances are read from the chain afterwards.
 */
export function useChainConfirmations(
  hash: string | null,
  required = 3,
): { outcome: ChainOutcome; progress: ConfirmProgress | null; elapsedMs: number } {
  const client = usePublicClient();
  const [state, setState] = useState<{
    hash: string;
    outcome: ChainOutcome;
    progress: ConfirmProgress;
  } | null>(null);
  const [elapsedMs, setElapsedMs] = useState(0);

  useEffect(() => {
    if (!hash || !client) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const started = Date.now();
    const look = async () => {
      let outcome: ChainOutcome = 'pending';
      let progress: ConfirmProgress = { state: 'pending' };
      try {
        const receipt = await client
          .getTransactionReceipt({ hash: hash as `0x${string}` })
          .catch((e: unknown) => {
            if (e instanceof Error && e.name === 'TransactionReceiptNotFoundError') return null;
            throw e;
          });
        if (receipt?.status === 'reverted') {
          outcome = 'reverted';
          progress = { state: 'reverted' };
        } else if (receipt) {
          const head = await client.getBlockNumber();
          const depth = head > receipt.blockNumber ? Number(head - receipt.blockNumber) : 0;
          if (depth >= required) {
            outcome = 'success';
            progress = { state: 'settled' };
          } else {
            progress = { state: 'confirming', confirmations: depth, required };
          }
        }
        if (!cancelled) setState({ hash, outcome, progress });
      } catch {
        // The RPC hiccuped: the next look asks again.
      }
      if (cancelled || (outcome as ChainOutcome) !== 'pending') return; // final: stop asking
      const elapsed = Date.now() - started;
      setElapsedMs(elapsed);
      timer = setTimeout(() => void look(), pollDelayMs(elapsed));
    };
    void look();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [hash, client, required]);

  const mine = state && state.hash === hash ? state : null;
  return { outcome: mine?.outcome ?? 'pending', progress: mine?.progress ?? null, elapsedMs };
}
