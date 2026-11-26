'use client';

import { useCallback, useEffect, useState } from 'react';
import { erc20Abi } from 'viem';
import type { Hex } from 'viem';
import { usePublicClient } from 'wagmi';

export interface PayerBalances {
  /** The settlement token (QUSDC) in base units. */
  qusdc: bigint;
  /** QIE in wei. */
  qie: bigint;
}

/**
 * The connected wallet's QUSDC and QIE, read from the chain. `null` until the first read and after a failed one: an
 * unreadable balance is never shown as zero. `refresh()` reads again (after a swap).
 */
export function usePayerBalances(
  account: string | undefined,
  token: string,
): { balances: PayerBalances | null; refresh: () => void } {
  const publicClient = usePublicClient();
  const [balances, setBalances] = useState<PayerBalances | null>(null);
  const [tick, setTick] = useState(0);
  const refresh = useCallback(() => setTick((t) => t + 1), []);

  useEffect(() => {
    if (!publicClient || !account) return;
    let cancelled = false;
    void Promise.all([
      publicClient.readContract({
        address: token as Hex,
        abi: erc20Abi,
        functionName: 'balanceOf',
        args: [account as Hex],
      }),
      publicClient.getBalance({ address: account as Hex }),
    ])
      .then(([qusdc, qie]) => {
        if (!cancelled) setBalances({ qusdc, qie });
      })
      .catch(() => {
        if (!cancelled) setBalances(null);
      });
    return () => {
      cancelled = true;
    };
  }, [publicClient, account, token, tick]);

  return { balances: account ? balances : null, refresh };
}
