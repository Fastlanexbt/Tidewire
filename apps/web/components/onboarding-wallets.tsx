'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Alert, Button } from '@/components/ui/primitives';
import { api, errorMessage } from '@/lib/api-client';
import { WalletConnectButton } from '@/components/wallet/wallet-connect-button';
import { linkOwnWallet } from '@/lib/wallet/flows';

export interface WalletRow {
  id: string;
  address: string;
  label: string;
  kind: 'EMBEDDED' | 'EXTERNAL';
  isReceiving: boolean;
  verified: boolean;
}

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

/**
 * Onboarding wallet step (HACKATHON_SCOPE.md): the person connects the wallet they already own, QIE Wallet first
 * or MetaMask, and proves it is theirs by signing a free message. There is no built-in wallet in the hackathon
 * scope, so nothing here promises one. If no wallet is installed the button becomes a clear "Get QIE Wallet" link.
 */
export function OnboardingWallets({ wallets }: { wallets: WalletRow[] }) {
  const router = useRouter();
  const [linked, setLinked] = useState<string | null>(null);
  const [finishing, setFinishing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** Records that the wallet step is finished (also when skipped), then goes to the app. */
  async function finish() {
    setFinishing(true);
    setError(null);
    try {
      await api.post('/api/v1/me/onboarding', {});
      router.push('/continue');
      router.refresh();
    } catch (e) {
      setError(errorMessage(e));
      setFinishing(false);
    }
  }

  return (
    <div className="space-y-6">
      <section aria-labelledby="connect" className="space-y-3">
        <h2 id="connect" className="text-h3 font-semibold text-text">
          Connect your wallet
        </h2>
        <p className="text-body text-text-muted">
          Tidewire never holds your money. Connect QIE Wallet (or MetaMask) and sign a short message
          to prove the wallet is yours. Signing is free and sends no money.
        </p>
        <WalletConnectButton
          action={{
            label: (name) => `Connect ${name}`,
            async run(args) {
              const row = await linkOwnWallet({ ...args, label: 'My wallet' });
              setLinked(row.address);
              router.refresh();
            },
          }}
        />
        {linked ? (
          <Alert tone="success">Wallet {short(linked)} is linked and verified.</Alert>
        ) : null}
      </section>

      {wallets.length > 0 ? (
        <section aria-labelledby="mine" className="space-y-2">
          <h2 id="mine" className="text-h3 font-semibold text-text">
            Your wallets
          </h2>
          <ul className="divide-y divide-border rounded-lg border border-border bg-surface">
            {wallets.map((w) => (
              <li
                key={w.id}
                className="flex items-center justify-between gap-3 px-4 py-3 text-body"
              >
                <span>
                  <span className="font-medium text-text">{w.label}</span>{' '}
                  <span className="font-mono text-caption text-text-muted">{short(w.address)}</span>
                </span>
                <span className="text-caption text-text-muted">
                  {w.verified ? 'Verified' : 'Not verified'}
                  {w.isReceiving ? ' · Receives payments' : ''}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <div className="space-y-2">
        {error ? <Alert>{error}</Alert> : null}
        <Button
          size="lg"
          variant={wallets.length > 0 ? 'primary' : 'secondary'}
          busy={finishing}
          onClick={() => void finish()}
        >
          {wallets.length > 0 ? 'Continue' : 'Skip for now'}
        </Button>
        {wallets.length === 0 ? (
          <p className="text-center text-caption text-text-muted">
            You can connect a wallet later, but you need one to receive or send payments.
          </p>
        ) : null}
      </div>
    </div>
  );
}
