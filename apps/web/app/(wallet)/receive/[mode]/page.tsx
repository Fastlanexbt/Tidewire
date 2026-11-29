import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { SubPageHeader } from '@/components/app/sub-page-header';
import { DepositView } from '@/components/receive/deposit-view';
import { RequestView } from '@/components/receive/request-view';
import { ButtonLink } from '@/components/ui/button-link';
import { EmptyState, ErrorState } from '@/components/ui/empty-state';
import { loadWalletHome } from '@/lib/api';
import { requireUser } from '@/lib/server/require-session';

export const dynamic = 'force-dynamic';

const TITLES = { deposit: 'Deposit', request: 'Request QUSDC' } as const;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ mode: string }>;
}): Promise<Metadata> {
  const { mode } = await params;
  return { title: mode === 'deposit' || mode === 'request' ? TITLES[mode] : 'Receive' };
}

/** /receive/deposit and /receive/request (Individual). Any other address under /receive is a 404. */
export default async function ReceiveModePage({ params }: { params: Promise<{ mode: string }> }) {
  const { mode } = await params;
  if (mode !== 'deposit' && mode !== 'request') notFound();
  const { ctx, me } = await requireUser();
  if (!ctx) return <ErrorState title="No account" description="Sign out and register again." />;
  const wallet = await loadWalletHome(ctx);
  const title = TITLES[mode];
  return (
    <div className="mx-auto max-w-md">
      <SubPageHeader title={title} backHref="/receive" />
      {wallet.primary ? (
        mode === 'deposit' ? (
          <DepositView
            handle={me.user.handle ?? null}
            address={wallet.primary.address}
            tokenSymbol={wallet.tokenSymbol}
          />
        ) : (
          <RequestView
            handle={me.user.handle ?? null}
            address={wallet.primary.address}
            tokenSymbol={wallet.tokenSymbol}
          />
        )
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
