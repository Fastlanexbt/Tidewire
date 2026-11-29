import type { ReactNode } from 'react';
import { IndividualFrame } from '@/components/app/individual-frame';

export const dynamic = 'force-dynamic';

/**
 * The Individual's wallet pages: /send, /receive and /swap. Like /home, they sit inside the Individual frame (session,
 * account type, shell); a Business account that opens one is sent to /app.
 */
export default function WalletLayout({ children }: { children: ReactNode }) {
  return <IndividualFrame>{children}</IndividualFrame>;
}
