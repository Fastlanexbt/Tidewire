import type { Metadata } from 'next';
import { SubPageHeader } from '@/components/app/sub-page-header';
import { SwapPanel } from '@/components/swap/swap-panel';
import { ErrorState } from '@/components/ui/empty-state';
import { requireUser } from '@/lib/server/require-session';

export const metadata: Metadata = { title: 'Swap' };
export const dynamic = 'force-dynamic';

/** /swap (Individual): swap QIE and QUSDC in either direction through QIEDEX (the same panel as the Business swap page). */
export default async function SwapPage() {
  const { deps } = await requireUser();
  let token: { address: string; symbol: string; decimals: number };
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
        {`Swap QIE and ${token.symbol} in either direction, through QIEDEX.`}
      </p>
      <SwapPanel
        tokenAddress={token.address}
        tokenSymbol={token.symbol}
        tokenDecimals={token.decimals}
      />
    </div>
  );
}
