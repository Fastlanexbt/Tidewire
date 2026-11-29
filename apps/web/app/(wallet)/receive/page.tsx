import type { Metadata } from 'next';
import { PageHeader } from '@/components/app/page-header';
import { ReceiveCard } from '@/components/receive/receive-card';
import { ButtonLink } from '@/components/ui/button-link';
import { EmptyState, ErrorState } from '@/components/ui/empty-state';
import { loadWalletHome } from '@/lib/api';
import { requireUser } from '@/lib/server/require-session';

export const metadata: Metadata = { title: 'Receive' };
export const dynamic = 'force-dynamic';

/** /receive (Individual): the @handle, the primary wallet address and a QR code of it, and a way to request an amount. */
export default async function ReceivePage() {
  const { ctx, me } = await requireUser();
  if (!ctx) return <ErrorState title="No account" description="Sign out and register again." />;
  const wallet = await loadWalletHome(ctx);
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Receive"
        title="Receive money"
        description="Share your @handle or wallet address. Anyone can send to it."
      />
      {wallet.primary ? (
        <ReceiveCard
          handle={me.user.handle ?? null}
          address={wallet.primary.address}
          tokenSymbol={wallet.tokenSymbol}
        />
      ) : (
        <EmptyState
          title="Connect a wallet first"
          description="Your wallet address is where money arrives. Connect QIE Wallet or MetaMask to get yours."
          action={
            <ButtonLink href="/onboarding" size="lg">
              Connect a wallet
            </ButtonLink>
          }
        />
      )}
    </div>
  );
}
