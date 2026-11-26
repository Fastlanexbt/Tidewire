import type { ReactNode } from 'react';
import { Providers } from '@/components/providers';

// The customer signs with their own wallet here, so the wallet providers (wagmi) load on this page and /p only.
export default function Layout({ children }: { children: ReactNode }) {
  return <Providers>{children}</Providers>;
}
