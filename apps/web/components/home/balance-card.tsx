import { ButtonLink } from '@/components/ui/button-link';
import { Card, CardTitle } from '@/components/ui/card';
import { CopyButton } from '@/components/ui/copy-button';
import type { WalletHomeView } from '@/lib/api';
import { shortAddress } from '@/lib/format';

/**
 * The balance card of the Individual home: QUSDC and QIE across the person's verified wallets, and the primary wallet's address
 * (shortened, with a copy button). A balance that cannot be read is "Unavailable", never zero.
 */
export function BalanceCard({ view }: { view: WalletHomeView }) {
  if (!view.primary) {
    return (
      <Card as="section">
        <CardTitle id="balance">Balance</CardTitle>
        <p className="mt-3 text-body text-text-muted">
          No wallet connected yet. Connect QIE Wallet or MetaMask to see your balance and to send
          and receive.
        </p>
        <div className="mt-4">
          <ButtonLink href="/onboarding" className="w-full sm:w-auto">
            Connect a wallet
          </ButtonLink>
        </div>
      </Card>
    );
  }
  return (
    <Card as="section">
      <CardTitle id="balance">Balance</CardTitle>
      <dl aria-labelledby="balance" className="mt-4 grid gap-4 sm:grid-cols-2">
        <div className="min-w-0">
          <dt className="t-eyebrow text-text-muted">{view.tokenSymbol}</dt>
          <dd className="t-amount mt-1 break-words text-[28px] font-semibold leading-9 text-text sm:text-h1">
            {view.qusdc ? view.qusdc.display : <span className="text-text-muted">Unavailable</span>}
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="t-eyebrow text-text-muted">QIE (for network fees)</dt>
          <dd className="t-amount mt-1 break-words text-[28px] font-semibold leading-9 text-text sm:text-h1">
            {view.qie ?? <span className="text-text-muted">Unavailable</span>}
          </dd>
        </div>
      </dl>
      <div className="mt-5 flex items-center justify-between gap-2 border-t border-border pt-4">
        <div className="min-w-0">
          <p className="t-eyebrow text-text-muted">
            Primary wallet
            {view.walletCount > 1 ? ` · balances across ${view.walletCount} wallets` : ''}
          </p>
          <p className="mt-1 font-mono text-body text-text" title={view.primary.address}>
            {shortAddress(view.primary.address)}
          </p>
        </div>
        <CopyButton value={view.primary.address} label="wallet address" touch />
      </div>
    </Card>
  );
}
