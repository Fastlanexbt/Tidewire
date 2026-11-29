import { isOnboarded } from '@tidewire/core';
import { redirect } from 'next/navigation';
import { AuthCard } from '@/components/auth/auth-card';
import { SignOutButton } from '@/components/sign-out-button';
import { postAuthPath } from '@/lib/home-path';
import { requireUser } from '@/lib/server/require-session';

/**
 * Where every sign-in and every email-verification link lands (email + password, "Continue with QIE Wallet", the link in
 * the verification email, the end of the wallet step). One decision, made on the server before anything renders
 * (see postAuthPath in lib/home-path.ts):
 * - a person who has not finished the wallet step (no wallet linked and no Skip) goes to /onboarding;
 * - otherwise a safe internal `?next=` path that their account type may see;
 * - otherwise their home: Individual → /home, Business and Global → /app (ACCOUNT_TYPES.md §2).
 */
export const dynamic = 'force-dynamic';

export default async function ContinuePage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const { next } = await searchParams;
  const { active, deps, me } = await requireUser();
  if (active) {
    redirect(
      postAuthPath({
        accountType: active.org.accountType,
        onboarded: await isOnboarded(deps.db, me.user.id),
        next,
      }),
    );
  }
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
