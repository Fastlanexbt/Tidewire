'use client';

import { useState } from 'react';
import { useConnect, useConnectors, useDisconnect } from 'wagmi';
import { CopyButton } from '@/components/ui/copy-button';
import { Popover } from '@/components/ui/popover';
import { Button } from '@/components/ui/primitives';
import { shortAddress } from '@/lib/format';
import { walletErrorMessage } from '@/lib/wallet/button-state';
import { dedupeWallets, isQieWallet, QIE_WALLET_URL, rankWallets } from '@/lib/wallet/connectors';
import { useWalletNetwork } from '@/lib/wallet/use-wallet-network';

/**
 * The wallet chip in the top bar: "Connect wallet" with ONE merged list (QIE Wallet first, then the other wallets the
 * browser announced, the generic "injected" entry only when nothing else is there), and once connected the shortened
 * address with a network badge ("QIE Mainnet", or "Wrong network"), copy, switch network and disconnect.
 */
export function WalletChip() {
  const net = useWalletNetwork();
  const connectors = useConnectors();
  const { connectAsync, isPending } = useConnect();
  const { disconnect } = useDisconnect();
  const [error, setError] = useState<string | null>(null);

  // One entry per wallet: ranked (QIE Wallet, MetaMask, the rest), the generic entry dropped when a named wallet exists,
  // and two connectors that carry the same name (for example an announced Rabby and an injected one) listed once.
  const seen = new Set<string>();
  const wallets = rankWallets(
    dedupeWallets(connectors.map((c) => ({ id: c.id, name: c.name }))),
  ).filter((w) => {
    const key = w.name.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  async function connect(id: string, close: () => void) {
    const connector = connectors.find((c) => c.id === id);
    if (!connector) return;
    setError(null);
    try {
      await connectAsync({ connector });
      close();
    } catch (e) {
      setError(walletErrorMessage(e));
    }
  }

  if (!net.connected) {
    return (
      <Popover
        label="connect a wallet"
        align="right"
        sheetOnPhone
        triggerClassName="!border !border-border-strong !bg-surface whitespace-nowrap"
        trigger={
          <span className="flex items-center gap-2">
            <span aria-hidden="true" className="size-2 rounded-full bg-border-strong" />
            {/* "Connect" alone on the narrowest phones; the full name is the accessible name from the label below. */}
            <span>
              Connect<span className="max-[400px]:sr-only"> wallet</span>
            </span>
          </span>
        }
      >
        {(close) => (
          <div className="w-full space-y-1 sm:w-72">
            <p className="t-eyebrow px-2 py-1 text-text-muted">Connect a wallet</p>
            {wallets.length === 0 ? (
              <p className="px-2 py-2 text-body text-text-muted">
                No wallet found in this browser. Install QIE Wallet, then reload.
              </p>
            ) : (
              <ul className="space-y-0.5">
                {wallets.map((wallet) => (
                  <li key={wallet.id}>
                    <button
                      type="button"
                      disabled={isPending}
                      onClick={() => void connect(wallet.id, close)}
                      className="flex w-full items-center justify-between gap-3 rounded-input px-3 py-2.5 text-left text-body font-medium text-text hover:bg-surface-2 disabled:opacity-60"
                    >
                      {wallet.id === 'injected' ? 'Browser wallet' : wallet.name}
                      {isQieWallet(wallet) ? (
                        <span className="tw-chip bg-brand-50 text-brand-700">First choice</span>
                      ) : null}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {error ? (
              <p role="alert" className="px-2 py-1 text-caption text-danger-600">
                {error}
              </p>
            ) : null}
            <p className="border-t border-border px-2 pt-2 text-caption text-text-muted">
              {wallets.some(isQieWallet) ? 'Need another wallet? ' : 'No QIE Wallet yet? '}
              <a
                href={QIE_WALLET_URL}
                target="_blank"
                rel="noreferrer noopener"
                className="font-medium text-brand-600 underline underline-offset-4"
              >
                Get QIE Wallet
              </a>
            </p>
          </div>
        )}
      </Popover>
    );
  }

  return (
    <Popover
      label="wallet"
      align="right"
      sheetOnPhone
      triggerClassName="!border !border-border-strong !bg-surface whitespace-nowrap"
      trigger={
        <span className="flex items-center gap-2">
          <span
            aria-hidden="true"
            className={`size-2 rounded-full ${net.onChain ? 'bg-success-600' : 'bg-warning-600'}`}
          />
          <span className="font-mono text-caption">{shortAddress(net.address ?? '')}</span>
          <span className="hidden text-caption font-medium text-text-muted sm:inline">
            {net.onChain ? net.networkName : 'Wrong network'}
          </span>
        </span>
      }
    >
      {(close) => (
        <div className="w-full space-y-3 p-1 sm:w-72">
          <div>
            <p className="t-eyebrow text-text-muted">Connected wallet</p>
            <p className="mt-1 flex items-center gap-1 font-mono text-caption text-text">
              <span className="break-all">{net.address}</span>
              <CopyButton value={net.address ?? ''} label="wallet address" />
            </p>
          </div>
          <p className="flex items-center gap-2 text-body text-text">
            <span
              aria-hidden="true"
              className={`size-2 rounded-full ${net.onChain ? 'bg-success-600' : 'bg-warning-600'}`}
            />
            {net.onChain ? net.networkName : `Not on ${net.networkName}`}
          </p>
          {net.wrongNetwork ? (
            <Button size="sm" busy={net.switching} onClick={() => void net.switchNetwork()}>
              Switch network
            </Button>
          ) : null}
          {net.error ? (
            <p role="alert" className="text-caption text-danger-600">
              {net.error}
            </p>
          ) : null}
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              disconnect();
              close();
            }}
          >
            Disconnect
          </Button>
        </div>
      )}
    </Popover>
  );
}
