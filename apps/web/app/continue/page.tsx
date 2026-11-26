import { isOnboarded } from '@tidewire/core';
import { redirect } from 'next/navigation';
import { AuthCard } from '@/components/auth/auth-card';
import { SignOutButton } from '@/components/sign-out-button';
import { requireUser } from '@/lib/server/require-session';

/**
 * Where every sign-in and every email-verification link lands. A person who has not finished the wallet step
 * (no wallet linked and no Skip) goes to /onboarding; everyone else goes straight to their app, routed by account
 * type (ACCOUNT_TYPES.md §2): Individual → /home, Business → /app. (Global arrives after the hackathon.)
 */
export const dynamic = 'force-dynamic';

export default async function ContinuePage() {
  const { active, deps, me } = await requireUser();
  if (active && !(await isOnboarded(deps.db, me.user.id))) redirect('/onboarding');
  if (active?.org.accountType === 'INDIVIDUAL') redirect('/home');
  if (active) redirect('/app');
  return (
    <AuthCard title="Almost there" subtitle="Your account does not have an organization yet.">
      <p className="text-body text-text-muted">
        Something interrupted setup. Sign out and register again, or contact support if this keeps
        happening.
      </p>
      <SignOutButton />
    </AuthCard>
  );
}
