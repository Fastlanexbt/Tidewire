import type { ReactNode } from 'react';
import { IndividualFrame } from '@/components/app/individual-frame';

export const dynamic = 'force-dynamic';

/** The Individual home: a Business account that opens /home is sent to /app (requireAccount in the frame). */
export default function HomeLayout({ children }: { children: ReactNode }) {
  return <IndividualFrame>{children}</IndividualFrame>;
}
