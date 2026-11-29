import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { SubPageHeader } from '@/components/app/sub-page-header';
import { isSendMode, MODE_TEXT } from '@/components/send/send-modes';
import { SendMoney } from '@/components/send/send-money';
import type { SendConfig } from '@/components/send/send-money';
import { ButtonLink } from '@/components/ui/button-link';
import { EmptyState, ErrorState } from '@/components/ui/empty-state';
import { requireUser, walletsFor } from '@/lib/server/require-session';

export const dynamic = 'force-dynamic';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ mode: string }>;
}): Promise<Metadata> {
  const { mode } = await params;
  return { title: isSendMode(mode) ? `Send to ${MODE_TEXT[mode].title}` : 'Send' };
}

/**
 * /send/handle and /send/address (Individual): the send form. The money is sent from a verified wallet of the person's own
 * account, signed in their wallet. Any other address under /send is a 404.
 */
export default async function SendFormPage({ params }: { params: Promise<{ mode: string }> }) {
  const { mode } = await params;
  if (!isSendMode(mode)) notFound();
  const sendMode = mode;
  const title = MODE_TEXT[sendMode].title;

  const signedIn = await requireUser();
  const linkedWallets = (await walletsFor(signedIn))
    .filter((w) => w.verified)
    .map((w) => w.address);
  if (linkedWallets.length === 0) {
    return (
      <div className="mx-auto max-w-2xl">
        <SubPageHeader title={title} backHref="/send" />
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
      <div className="mx-auto max-w-2xl">
        <SubPageHeader title={title} backHref="/send" />
        <ErrorState
          title="The network is not answering"
          description="We could not read the QIE network just now, so we cannot show the fee. Nothing was sent. Try again in a moment."
        />
      </div>
    );
  }
  return (
    <div className="mx-auto max-w-2xl">
      <SubPageHeader title={title} backHref="/send" />
      <SendMoney mode={sendMode} config={config} linkedWallets={linkedWallets} />
    </div>
  );
}
