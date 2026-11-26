import type { ReactNode } from 'react';
import { Providers } from '@/components/providers';

// The send flow signs with the person's wallet, so the wallet providers (wagmi) load here and nowhere else in /app.
export default function Layout({ children }: { children: ReactNode }) {
  return <Providers>{children}</Providers>;
}
