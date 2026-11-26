'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { WagmiProvider } from 'wagmi';
import { createWagmiConfig } from '@/lib/wallet/wagmi-config';

/** Client-side providers: wagmi (wallet connection) and react-query (which wagmi uses for its state). */
export function Providers({ children }: { children: ReactNode }) {
  const [config] = useState(createWagmiConfig);
  const [queryClient] = useState(() => new QueryClient());
  return (
    <WagmiProvider config={config}>
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    </WagmiProvider>
  );
}
