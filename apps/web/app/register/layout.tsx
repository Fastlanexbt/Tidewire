import type { ReactNode } from 'react';
import { Providers } from '@/components/providers';

// Wallet providers (wagmi) load only where a wallet is used, so the landing page ships no wallet code.
export default function Layout({ children }: { children: ReactNode }) {
  return <Providers>{children}</Providers>;
}
