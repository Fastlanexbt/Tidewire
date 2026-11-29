import type { Metadata } from 'next';
import { PageHeader } from '@/components/app/page-header';
import { SendMoney } from '@/components/send/send-money';
import type { SendConfig } from '@/components/send/send-money';
import { ButtonLink } from '@/components/ui/button-link';
import { EmptyState, ErrorState } from '@/components/ui/empty-state';
import { requireUser, walletsFor } from '@/lib/server/require-session';

export const metadata: Metadata = { title: 'Send' };
export const dynamic = 'force-dynamic';

/** /send (Individual): the money is sent from a verified wallet of the person's own account, signed in their wallet. */
export default async function SendPage() {
  const signedIn = await requireUser();
  const linkedWallets = (await walletsFor(signedIn))
    .filter((w) => w.verified)
    .map((w) => w.address);
  if (linkedWallets.length === 0) {
    return (
      <div className="space-y-6">
        <PageHeader eyebrow="Send" title="Send money" />
        <EmptyState
          title="Connect a wallet first"
          description="Money is sent from your own wallet. Connect QIE Wallet or MetaMask, then come back."
          action={
            <ButtonLink href="/onboarding" size="lg">
              Connect a wallet
            </ButtonLink>
          }
        />
      </div>
    );
  }
  let config: SendConfig;
  try {
    const payout = await signedIn.deps.payoutConfig();
    config = {
      chainId: payout.chainId,
      tokenAddress: payout.token.address,
      tokenSymbol: payout.token.symbol,
      payoutFeeBps: payout.payoutFeeBps,
    };
  } catch {
    return (
      <ErrorState
        title="The network is not answering"
        description="We could not read the QIE network just now, so we cannot show the fee. Nothing was sent. Try again in a moment."
      />
    );
  }
  return <SendMoney config={config} linkedWallets={linkedWallets} />;
}
