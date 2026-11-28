import type { Metadata } from 'next';
import { AuthCard } from '@/components/auth/auth-card';
import { OnboardingWallets } from '@/components/onboarding-wallets';
import { requireUser, walletsFor } from '@/lib/server/require-session';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = { title: 'Connect your wallet' };

export default async function OnboardingPage() {
  const signedIn = await requireUser();
  const wallets = await walletsFor(signedIn);
  return (
    <AuthCard
      step={4}
      title="One last step"
      subtitle={`Account created for ${signedIn.active?.org.name ?? signedIn.me.user.email}.`}
    >
      <OnboardingWallets wallets={wallets} />
    </AuthCard>
  );
}
