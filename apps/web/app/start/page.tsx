import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { SetupForm } from '@/components/auth/setup-form';
import { postAuthPath } from '@/lib/home-path';
import { requireUser } from '@/lib/server/require-session';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Set up your account' };

/**
 * /start: the one short step after the first email code of a new address ("How will you use Tidewire?"). A person who already
 * has an account never sees it: they are sent to their home.
 */
export default async function StartPage() {
  const { active, me } = await requireUser();
  if (active) redirect(postAuthPath({ accountType: active.org.accountType }));
  return <SetupForm email={me.user.email} name={me.user.name} />;
}
