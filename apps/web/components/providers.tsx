'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { WagmiProvider } from 'wagmi';
import { LocalWalletHost } from '@/components/wallet/local/local-wallet-host';
import { WalletNetworkGuard } from '@/components/wallet/network-guard';
import { bridgeWindowQie } from '@/lib/wallet/qie-provider-bridge';
import type { BridgeWindow } from '@/lib/wallet/qie-provider-bridge';
import { createWagmiConfig } from '@/lib/wallet/wagmi-config';

/** Client-side providers: wagmi (wallet connection) and react-query (which wagmi uses for its state). */
export function Providers({ children }: { children: ReactNode }) {
  const [config] = useState(createWagmiConfig);
  const [queryClient] = useState(() => new QueryClient());
  // QIE Wallet exposes `window.qie`: make sure it is found (and listed first) even when it does not announce itself.
  useEffect(() => bridgeWindowQie(window as unknown as BridgeWindow), []);
  return (
    <WagmiProvider config={config}>
      <QueryClientProvider client={queryClient}>
        {children}
        {/* The wallet a person created in this browser: lists itself with the other wallets and draws its prompts. */}
        <LocalWalletHost />
        {/* Right after a wallet connects on another network, asks it once to move to QIE Mainnet (or add it). */}
        <WalletNetworkGuard />
      </QueryClientProvider>
    </WagmiProvider>
  );
}
