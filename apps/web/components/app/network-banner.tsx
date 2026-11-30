'use client';

import { Button } from '@/components/ui/primitives';
import { useWalletConnection } from '@/lib/wallet/use-wallet-connection';

/** Shown across the whole app while the connected wallet is on another network than QIE Mainnet. */
export function NetworkBanner() {
  const net = useWalletConnection();
  if (!net.wrongNetwork) return null;
  return (
    <div
      role="status"
      data-testid="network-banner"
      className="border-b border-warning-600/30 bg-warning-50 px-4 py-3 lg:px-8"
    >
      <div className="mx-auto flex max-w-content flex-wrap items-center justify-between gap-3">
        <p className="text-body text-text">
          <strong className="font-semibold">Your wallet is on another network.</strong> Switch to{' '}
          {net.networkName} to send or receive payments here.
          {net.error ? <span className="ml-2 text-danger-600">{net.error}</span> : null}
        </p>
        <Button
          full={false}
          size="sm"
          variant="dark"
          busy={net.switching}
          onClick={() => void net.switchNetwork()}
        >
          Switch to {net.networkName}
        </Button>
      </div>
    </div>
  );
}
