'use client';

import { WalletBalances } from '@/components/wallet/wallet-balances';
import type { WalletHomeView } from '@/lib/api';

/**
 * The Individual home balance card. All of its content is the shared <WalletBalances> (the same display and states the Business
 * overview, Send, Swap and the wallet chip use): "Total balance", the figure (dollars, or the QIE amount with "USD value
 * unavailable"), the QIE and QUSDC rows, the address, a refresh and the hide/show eye. It follows the wallet the chip shows; the
 * account's own wallet (`view.primary`) is only the fallback when nothing is connected in this browser.
 */
export function HeroBalance({ view }: { view: WalletHomeView }) {
  return (
    <section aria-labelledby="total-balance" className="tw-card-dark rounded-[28px] p-5 sm:p-6">
      <h2 id="total-balance" className="mb-2 text-body font-medium text-text-inverse/80">
        Total balance
      </h2>
      <WalletBalances
        variant="hero"
        tone="dark"
        hideable
        fallbackAddress={view.primary?.address ?? null}
      />
    </section>
  );
}
