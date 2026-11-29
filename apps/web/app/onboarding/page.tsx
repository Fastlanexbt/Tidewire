import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AuthCard } from '@/components/auth/auth-card';
import { OnboardingWallets } from '@/components/onboarding-wallets';
import { START_PATH } from '@/lib/home-path';
import { requireUser, walletsFor } from '@/lib/server/require-session';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = { title: 'Connect your wallet' };

/**
 * /onboarding: the optional checklist. Connecting a wallet is the one item; nothing here is required to reach the home page
 * (Home offers "Connect a wallet" too), so "Skip for now" is always there.
 */
export default async function OnboardingPage() {
  const signedIn = await requireUser();
  if (!signedIn.active) redirect(START_PATH); // the account is not set up yet
  const wallets = await walletsFor(signedIn);
  return (
    <AuthCard
      title="Connect your wallet"
      subtitle={`Optional. Your account for ${signedIn.active.org.name} is ready; a wallet lets you send and receive.`}
    >
      <OnboardingWallets wallets={wallets} />
    </AuthCard>
  );
}
