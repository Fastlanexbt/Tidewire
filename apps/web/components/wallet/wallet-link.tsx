'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { useSignMessage } from 'wagmi';
import { ButtonLink } from '@/components/ui/button-link';
import { EmptyState } from '@/components/ui/empty-state';
import { Alert, Button } from '@/components/ui/primitives';
import { errorMessage } from '@/lib/api-client';
import { linkOwnWallet } from '@/lib/wallet/flows';
import { useWalletConnection } from '@/lib/wallet/use-wallet-connection';
import { WalletBalances } from './wallet-balances';

/**
 * What a screen says about "your wallet" once it knows two things: is a wallet CONNECTED in this browser (the one connection every
 * screen reads, useWalletConnection) and is it LINKED to the account (the server's verified list). One rule, used by the Individual
 * and the Business screens:
 *   connected + linked      nothing to ask
 *   connected, not linked   "Link this wallet" (a free signed message), never "Connect a wallet"
 *   connected, wrong chain  "Switch to QIE Mainnet", never "Connect a wallet"
 *   not connected           "Connect a wallet" (the only time that prompt exists)
 */

const same = (a: string, b?: string) => b !== undefined && a.toLowerCase() === b.toLowerCase();

/** The connected wallet, and whether the account already has it (the connection is "settling" until the page has hydrated). */
export function useWalletLinkState(linked: string[]) {
  const c = useWalletConnection();
  return {
    settling: c.settling,
    connected: c.connected,
    wrongNetwork: c.wrongNetwork,
    address: c.address,
    isLinked: c.connected && linked.some((w) => same(w, c.address)),
  };
}

/** "Switch to QIE Mainnet": the one action for a wallet that is connected on another network. */
export function SwitchNetworkButton({
  full = false,
  size = 'md',
  variant = 'primary',
}: {
  full?: boolean;
  size?: 'sm' | 'md' | 'lg';
  variant?: 'primary' | 'secondary';
}) {
  const c = useWalletConnection();
  return (
    <div className="space-y-2">
      <Button
        full={full}
        size={size}
        variant={variant}
        busy={c.switching}
        onClick={() => void c.switchNetwork()}
      >
        Switch to {c.networkName}
      </Button>
      {c.error ? <Alert>{c.error}</Alert> : null}
    </div>
  );
}

/** "Link this wallet": proves the connected wallet is the person's (one free signature) and adds it to the account. */
export function LinkThisWalletButton({
  full = false,
  size = 'md',
  variant = 'primary',
}: {
  full?: boolean;
  size?: 'sm' | 'md' | 'lg';
  variant?: 'primary' | 'secondary';
}) {
  const router = useRouter();
  const { address, connector } = useWalletConnection();
  const { signMessageAsync } = useSignMessage();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function link() {
    if (!address) return;
    setBusy(true);
    setError(null);
    try {
      await linkOwnWallet({
        address,
        label: 'My wallet',
        sign: (message) => signMessageAsync({ message, account: address, connector }),
      });
      router.refresh();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2">
      <Button full={full} size={size} variant={variant} busy={busy} onClick={() => void link()}>
        {busy ? 'Confirm in your wallet…' : 'Link this wallet'}
      </Button>
      {error ? <Alert>{error}</Alert> : null}
    </div>
  );
}

/**
 * The call to action beside a wallet: "Switch to QIE Mainnet" when the connected wallet is on another network, "Manage wallets"
 * when the account has one, "Link this wallet" when one is connected but not linked yet, "Connect a wallet" only when nothing is
 * connected and nothing is linked.
 */
export function WalletLinkCta({
  linked,
  size = 'sm',
  variant = 'secondary',
}: {
  linked: string[];
  size?: 'sm' | 'md' | 'lg';
  variant?: 'primary' | 'secondary';
}) {
  const state = useWalletLinkState(linked);
  if (state.wrongNetwork) return <SwitchNetworkButton size={size} variant={variant} />;
  if (state.connected && !state.isLinked) {
    return <LinkThisWalletButton size={size} variant={variant} />;
  }
  const label = state.settling
    ? 'Wallets'
    : linked.length > 0 || state.connected
      ? 'Manage wallets'
      : 'Connect a wallet';
  return (
    <ButtonLink href="/onboarding" variant={variant} size={size}>
      {label}
    </ButtonLink>
  );
}

/** The wallet step of the Business setup checklist: its words follow the connection ("Connect your wallet" / "Link your wallet"). */
export function WalletChecklistText() {
  const state = useWalletLinkState([]);
  return state.connected ? (
    <div>
      <p className="text-body font-medium text-text">Link your wallet</p>
      <p className="text-caption text-text-muted">
        Your wallet is connected. Link it to your account with one free signature to receive
        payments and pay from it. Tidewire never holds your money.
      </p>
    </div>
  ) : (
    <div>
      <p className="text-body font-medium text-text">Connect your wallet</p>
      <p className="text-caption text-text-muted">
        QIE Wallet or MetaMask, or create one. It is where you receive payments and pay from.
        Tidewire never holds your money.
      </p>
    </div>
  );
}

/** A wallet is connected but not linked: its address and balances, and the one action that makes it the account's. */
export function LinkWalletPanel({ what }: { what: string }) {
  return (
    <div className="space-y-4">
      <Alert tone="info">
        Your wallet is connected, but it is not linked to your account yet. Link it with one free
        signature to {what}.
      </Alert>
      <WalletBalances variant="list" />
      <LinkThisWalletButton full size="lg" />
    </div>
  );
}

/**
 * Wraps a screen that needs a wallet linked to the account (send, request, payouts). Linked: the screen. Connected but not linked:
 * the link panel. Neither: the "Connect a wallet" prompt. While the connection is being restored, a skeleton, never the prompt.
 */
export function WalletRequired({
  linked,
  what,
  children,
}: {
  linked: string[];
  /** Finishes "Link it with one free signature to …". */
  what: string;
  children: ReactNode;
}) {
  const state = useWalletLinkState(linked);
  if (linked.length > 0) return <>{children}</>;
  if (state.settling) {
    return (
      <div
        role="status"
        aria-busy="true"
        className="h-40 motion-safe:animate-pulse rounded-card bg-surface-2"
      >
        <span className="sr-only">Loading…</span>
      </div>
    );
  }
  if (state.connected) return <LinkWalletPanel what={what} />;
  return (
    <EmptyState
      title="Connect a wallet first"
      description="Money is sent and received with your own wallet. Connect QIE Wallet or MetaMask, or create one, then come back."
      action={
        <ButtonLink href="/onboarding" size="lg">
          Connect a wallet
        </ButtonLink>
      }
    />
  );
}

/** For screens that only show an address: it is `primary` when the account has a wallet, else the connected one. */
export function useDisplayAddress(primary: string | null): {
  address: string | null;
  settling: boolean;
} {
  const state = useWalletLinkState(primary ? [primary] : []);
  return {
    address: primary ?? state.address ?? null,
    settling: primary === null && state.settling,
  };
}
