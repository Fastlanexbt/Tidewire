import type { Metadata } from 'next';
import { Logo } from '@/components/brand/logo';
import { ButtonLink } from '@/components/ui/button-link';
import { Card, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { SignOutButton } from '@/components/sign-out-button';
import { requireUser, walletsFor } from '@/lib/server/require-session';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = { title: 'Home' };

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

/** PLACEHOLDER for the Individual home (a STRETCH item: the mobile wallet home arrives in M5b). */
export default async function IndividualHome() {
  const signedIn = await requireUser();
  const wallets = await walletsFor(signedIn);
  const { me } = signedIn;
  return (
    <main id="main" className="mx-auto max-w-md space-y-6 px-4 py-8">
      <header className="flex items-center justify-between gap-4">
        <Logo />
        <SignOutButton variant="ghost" />
      </header>
      <div>
        <h1 className="text-h1 font-semibold text-text">
          {me.user.handle ? `@${me.user.handle}` : me.user.name}
        </h1>
        <p className="text-body text-text-muted">{me.user.email}</p>
      </div>
      <Card as="section">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <CardTitle id="wallets">Your wallets</CardTitle>
          <ButtonLink href="/onboarding" variant="secondary" size="sm">
            {wallets.length === 0 ? 'Connect a wallet' : 'Manage wallets'}
          </ButtonLink>
        </div>
        {wallets.length === 0 ? (
          <p className="mt-3 text-body text-text-muted">
            No wallet connected yet. Connect QIE Wallet or MetaMask to send and receive.
          </p>
        ) : (
          <ul aria-labelledby="wallets" className="mt-3 divide-y divide-border">
            {wallets.map((w) => (
              <li key={w.id} className="py-3 text-body">
                <span className="font-medium text-text">{w.label}</span>{' '}
                <span className="font-mono text-caption text-text-muted" title={w.address}>
                  {short(w.address)}
                </span>
                <span className="block text-caption text-text-muted">
                  {w.verified ? 'Verified' : 'Not verified'}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <EmptyState
        title="Balance, Send and Receive"
        description="The personal home is still being built."
      />
    </main>
  );
}
