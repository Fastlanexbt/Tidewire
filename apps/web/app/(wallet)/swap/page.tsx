import type { Metadata } from 'next';
import { SubPageHeader } from '@/components/app/sub-page-header';
import { SwapCard } from '@/components/swap/swap-card';
import { ErrorState } from '@/components/ui/empty-state';
import { requireUser } from '@/lib/server/require-session';

export const metadata: Metadata = { title: 'Swap' };
export const dynamic = 'force-dynamic';

/** /swap (Individual): buy QUSDC with QIE through QIEDEX, the same integration the checkout's Pay with QIE uses. */
export default async function SwapPage() {
  const { deps } = await requireUser();
  let token: { address: string; symbol: string };
  try {
    token = (await deps.payoutConfig()).token;
  } catch {
    return (
      <div className="mx-auto max-w-md">
        <SubPageHeader title="Swap" />
        <ErrorState
          title="The network is not answering"
          description="We could not read the QIE network just now. Nothing was swapped. Try again in a moment."
        />
      </div>
    );
  }
  return (
    <div className="mx-auto max-w-md">
      <SubPageHeader title="Swap" />
      <p className="mb-6 text-center text-body text-text-muted">
        {`Swap QIE for ${token.symbol}: buy the ${token.symbol} you need with QIE, through QIEDEX.`}
      </p>
      <SwapCard tokenAddress={token.address} tokenSymbol={token.symbol} />
    </div>
  );
}
