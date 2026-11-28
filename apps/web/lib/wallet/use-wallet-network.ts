'use client';

import { useState } from 'react';
import { useAccount } from 'wagmi';
import { appChainId, appChainParams } from './app-chain';
import { switchToChain } from './switch-chain';
import type { Eip1193Provider } from './switch-chain';

/**
 * Where the connected wallet is relative to the app's chain (QIE Mainnet, 1990, in production): the wallet chip and the
 * global "wrong network" banner both read it, and "Switch network" calls the same switch-or-add-chain helper as the
 * connect buttons (a 4902 "unknown chain" answer adds the chain).
 */
export function useWalletNetwork() {
  const { address, chainId, status, connector } = useAccount();
  const [switching, setSwitching] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const connected = status === 'connected' && address !== undefined;
  const onChain = connected && chainId === appChainId();

  async function switchNetwork() {
    if (!connector) return;
    setSwitching(true);
    setError(null);
    try {
      const provider = (await connector.getProvider()) as Eip1193Provider;
      const result = await switchToChain(provider, appChainParams());
      if (!result.ok) setError(result.message);
    } catch {
      setError('Your wallet did not switch networks. Switch it in the wallet, then try again.');
    } finally {
      setSwitching(false);
    }
  }

  return {
    address,
    connected,
    onChain,
    wrongNetwork: connected && !onChain,
    networkName: appChainParams().name,
    switching,
    error,
    switchNetwork,
  };
}
