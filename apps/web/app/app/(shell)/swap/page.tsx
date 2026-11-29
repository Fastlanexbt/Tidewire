import type { Metadata } from 'next';
import { SwapPanel } from '@/components/swap/swap-panel';
import { ErrorState } from '@/components/ui/empty-state';
import { requireUser } from '@/lib/server/require-session';

export const metadata: Metadata = { title: 'Swap' };
export const dynamic = 'force-dynamic';

/** /app/swap (Business): the same swap panel as the Individual's /swap: QIE and QUSDC in either direction, through QIEDEX. */
export default async function BusinessSwapPage() {
  const { deps } = await requireUser();
  let token: { address: string; symbol: string; decimals: number };
  try {
    token = (await deps.payoutConfig()).token;
  } catch {
    return (
      <ErrorState
        title="The network is not answering"
        description="We could not read the QIE network just now. Nothing was swapped. Try again in a moment."
      />
    );
  }
  return (
    <div className="mx-auto max-w-md space-y-6">
      <header>
        <h1 className="text-h2 font-semibold text-text">Swap</h1>
        <p className="mt-1 text-body text-text-muted">
          {`Swap QIE and ${token.symbol} in either direction, through QIEDEX, from the wallet you have connected.`}
        </p>
      </header>
      <SwapPanel
        tokenAddress={token.address}
        tokenSymbol={token.symbol}
        tokenDecimals={token.decimals}
      />
    </div>
  );
}
