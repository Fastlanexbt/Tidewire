import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AddBusinessForm } from '@/components/auth/add-business-form';
import { SetupForm } from '@/components/auth/setup-form';
import { postAuthPath } from '@/lib/home-path';
import { requireUser } from '@/lib/server/require-session';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Set up your account' };

/**
 * /start: the one short step after the first email code of a new address ("How will you use Tidewire?", nothing preselected).
 * A person who already has an account never sees it, except through `?add=business` ("Add a Business account" in the account
 * menu); otherwise they are sent to their home.
 */
export default async function StartPage({
  searchParams,
}: {
  searchParams: Promise<{ add?: string }>;
}) {
  const { add } = await searchParams;
  const { active, me } = await requireUser();
  if (active) {
    if (add === 'business') return <AddBusinessForm email={me.user.email} />;
    redirect(postAuthPath({ accountType: active.org.accountType }));
  }
  return <SetupForm email={me.user.email} name={me.user.name} />;
}
