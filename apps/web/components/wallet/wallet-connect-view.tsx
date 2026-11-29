import type { ReactNode } from 'react';
import { ExternalButtonLink } from '@/components/ui/button-link';
import { Alert, Button } from '@/components/ui/primitives';
import type { ConnectState } from '@/lib/wallet/button-state';
import { isQieWallet, QIE_WALLET_URL } from '@/lib/wallet/connectors';
import type { WalletOption } from '@/lib/wallet/connectors';

/**
 * What the wallet connect button looks like in each state. Purely presentational (no wagmi), so the design
 * showcase can render every state; `WalletConnectButton` supplies the live state and the handlers.
 * QIE Wallet is always listed first (the list arrives already ranked from `connectState`).
 */

export type ConnectViewState = ConnectState | { kind: 'signing' };

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

export function WalletConnectView({
  state,
  fallbackWallets,
  label,
  onPick,
  onDisconnect,
  startOptions,
}: {
  state: ConnectViewState;
  /** Wallets to offer in the states that do not carry their own list (connected, wrong network). */
  fallbackWallets: WalletOption[];
  /** For example "Continue with QIE Wallet"; the wallet name replaces "QIE Wallet" for other wallets. */
  label: (walletName: string) => string;
  onPick: (walletId: string) => void;
  onDisconnect: () => void;
  /** For a person with no wallet: \"Create a wallet for me\" and \"Import with recovery phrase\" (the connect button supplies them where they are offered). */
  startOptions?: ReactNode;
}) {
  if (state.kind === 'no-wallet') {
    return (
      <div className="space-y-2 text-center">
        <ExternalButtonLink href={QIE_WALLET_URL} variant="secondary" size="lg" className="w-full">
          Get QIE Wallet
        </ExternalButtonLink>
        <p className="text-caption text-text-muted">
          No wallet found in this browser. Install QIE Wallet (or MetaMask), then reload this page.
        </p>
        {startOptions}
      </div>
    );
  }

  if (state.kind === 'connecting') {
    return (
      <Button busy size="lg" aria-live="polite">
        Connecting to {state.walletName}…
      </Button>
    );
  }
  if (state.kind === 'switching') {
    return (
      <Button busy size="lg" aria-live="polite">
        Switching to the QIE network…
      </Button>
    );
  }
  if (state.kind === 'signing') {
    return (
      <Button busy size="lg" aria-live="polite">
        Confirm in your wallet…
      </Button>
    );
  }

  // idle, error, wrong-network and connected all offer the wallets to start (or retry) from.
  const list = state.kind === 'idle' || state.kind === 'error' ? state.wallets : fallbackWallets;
  return (
    <div className="space-y-2">
      {state.kind === 'error' ? <Alert>{state.message}</Alert> : null}
      {state.kind === 'wrong-network' ? (
        <Alert tone="info">Your wallet is on another network. We will switch it for you.</Alert>
      ) : null}
      {startOptions && (state.kind === 'idle' || state.kind === 'error') ? (
        <p className="t-eyebrow text-text-muted">Connect existing wallet</p>
      ) : null}
      {list.map((w) => (
        <Button
          key={w.id}
          size="lg"
          variant={isQieWallet(w) ? 'primary' : 'secondary'}
          onClick={() => onPick(w.id)}
        >
          {label(w.id === 'injected' ? 'browser wallet' : w.name)}
        </Button>
      ))}
      {state.kind === 'idle' || state.kind === 'error' ? startOptions : null}
      {state.kind === 'connected' || state.kind === 'wrong-network' ? (
        <p className="flex items-center justify-center gap-2 text-center text-caption text-text-muted">
          <span
            aria-hidden="true"
            className={`size-2 rounded-full ${
              state.kind === 'connected' ? 'bg-success-600' : 'bg-warning-600'
            }`}
          />
          <span>
            {state.kind === 'connected' ? 'Connected' : 'Wrong network'} as {short(state.address)}.
          </span>
          <button type="button" className="underline underline-offset-2" onClick={onDisconnect}>
            Disconnect
          </button>
        </p>
      ) : null}
    </div>
  );
}
