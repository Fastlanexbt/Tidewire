import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { SubPageHeader } from '@/components/app/sub-page-header';
import { isSendMode, MODE_TEXT } from '@/components/send/send-modes';
import { SendMoney } from '@/components/send/send-money';
import type { SendConfig } from '@/components/send/send-money';
import { ErrorState } from '@/components/ui/empty-state';
import { WalletRequired } from '@/components/wallet/wallet-link';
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
      {/* A wallet that is connected but not linked gets "Link this wallet", never "Connect a wallet". */}
      <WalletRequired linked={linkedWallets} what="send money">
        <SendMoney mode={sendMode} config={config} linkedWallets={linkedWallets} />
      </WalletRequired>
    </div>
  );
}
