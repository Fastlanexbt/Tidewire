'use client';

import { useEffect } from 'react';
import { autoSwitchKey } from '@/lib/wallet/connection';
import { clearSwitchError } from '@/lib/wallet/network-switch';
import { useWalletConnection } from '@/lib/wallet/use-wallet-connection';

/** The wallet-and-chain pairs already asked, for the life of the page (a route group that remounts the providers asks no one twice). */
const asked = new Set<string>();

/**
 * Mounted once, inside the wallet providers: right after a wallet connects (or a restored connection turns out to be on another
 * chain) it asks the wallet to move to QIE Mainnet (`wallet_switchEthereumChain`, then `wallet_addEthereumChain` if the wallet does
 * not know the chain). It asks ONCE per wallet and chain pair: a person who says no is not asked again until they connect again or
 * press "Switch to QIE Mainnet"; the screens keep saying "Switch to QIE Mainnet" (never "Connect a wallet") meanwhile.
 * Draws nothing.
 */
export function WalletNetworkGuard() {
  const { state, address, chainId, switchNetwork } = useWalletConnection();
  const key = autoSwitchKey({ state, address, chainId });

  useEffect(() => {
    if (state === 'disconnected') {
      asked.clear();
      clearSwitchError();
      return;
    }
    if (key === null || asked.has(key)) return;
    asked.add(key);
    void switchNetwork();
  }, [state, key, switchNetwork]);

  return null;
}
