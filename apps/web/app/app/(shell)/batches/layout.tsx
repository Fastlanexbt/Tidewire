import type { ReactNode } from 'react';
import { Providers } from '@/components/providers';

// A batch is signed with the person's wallet, so the wallet providers (wagmi) load here.
export default function Layout({ children }: { children: ReactNode }) {
  return <Providers>{children}</Providers>;
}
