'use client';

import { DepositView } from '@/components/receive/deposit-view';
import { ButtonLink } from '@/components/ui/button-link';
import { EmptyState } from '@/components/ui/empty-state';
import { LinkWalletPanel, useWalletLinkState } from '@/components/wallet/wallet-link';

/**
 * /receive/deposit and /receive/request for an account with NO linked wallet. What is shown follows the wallet chip: a connected
 * wallet can receive deposits at its address right away (a deposit needs no account), but a payment request needs the wallet to be
 * the account's (link it with a signature); only with nothing connected is "Connect a wallet" offered.
 */
export function ReceiveUnlinked({
  mode,
  handle,
  tokenSymbol,
}: {
  mode: 'deposit' | 'request';
  handle: string | null;
  tokenSymbol: string;
}) {
  const state = useWalletLinkState([]);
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
  if (state.connected && state.address) {
    return mode === 'deposit' ? (
      <DepositView handle={handle} address={state.address} tokenSymbol={tokenSymbol} />
    ) : (
      <LinkWalletPanel what="request payments" />
    );
  }
  return (
    <EmptyState
      title="Connect a wallet first"
      description="Your wallet address is where money arrives. Connect QIE Wallet or MetaMask, or create one, to get yours."
      action={
        <ButtonLink href="/onboarding" size="lg">
          Connect a wallet
        </ButtonLink>
      }
    />
  );
}
