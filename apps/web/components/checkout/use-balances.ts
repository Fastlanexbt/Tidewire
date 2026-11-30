'use client';

import { isAppToken, useWalletBalances } from '@/lib/wallet/balances/use-wallet-balances';

export interface PayerBalances {
  /** The settlement token (QUSDC) in base units. */
  qusdc: bigint;
  /** QIE in wei. */
  qie: bigint;
}

/**
 * The connected wallet's QUSDC and QIE for the checkout's "Pay with QIE" offer: the SAME numbers every other screen shows (the
 * shared hook, `useWalletBalances`, which follows the connected wallet); this is only the shape the checkout wants. `null` until the
 * first read and after a failed one: an unreadable balance is never shown as zero. `refresh()` reads again (after a swap). The token
 * must be this deployment's settlement token (the one the shared hook reads), else there are no numbers.
 */
export function usePayerBalances(
  account: string | undefined,
  token: string,
): { balances: PayerBalances | null; refresh: () => void } {
  const { snapshot, address, refresh } = useWalletBalances();
  const same =
    account !== undefined && address !== null && account.toLowerCase() === address.toLowerCase();
  const balances =
    same && snapshot && snapshot.tokenUnits !== null && isAppToken(token)
      ? { qusdc: snapshot.tokenUnits, qie: snapshot.qieWei }
      : null;
  return { balances, refresh };
}
