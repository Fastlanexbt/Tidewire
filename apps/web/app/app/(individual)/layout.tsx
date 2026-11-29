import type { ReactNode } from 'react';
import { IndividualFrame } from '@/components/app/individual-frame';

export const dynamic = 'force-dynamic';

/**
 * The pages under /app that belong to an Individual (today: /app/history). Business pages live in the sibling (shell)
 * group; a Business account that opens one of these is sent to /app.
 */
export default function IndividualLayout({ children }: { children: ReactNode }) {
  return <IndividualFrame>{children}</IndividualFrame>;
}
