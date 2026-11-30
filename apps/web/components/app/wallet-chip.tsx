'use client';

import { useState } from 'react';
import { useConnect } from 'wagmi';
import { CopyButton } from '@/components/ui/copy-button';
import { Popover } from '@/components/ui/popover';
import { Button } from '@/components/ui/primitives';
import { shortAddress } from '@/lib/format';
import { walletErrorMessage } from '@/lib/wallet/button-state';
import { dedupeWallets, isQieWallet, QIE_WALLET_URL, rankWallets } from '@/lib/wallet/connectors';
import { openWalletDialog } from '@/lib/wallet/local/dialogs';
import { lockWallet } from '@/lib/wallet/local/session';
import { useWalletConnectors } from '@/lib/wallet/use-wallet-connectors';
import { useWalletConnection } from '@/lib/wallet/use-wallet-connection';
import { useLocalWallet } from '@/components/wallet/local/local-wallet-host';
import { WalletBalances } from '@/components/wallet/wallet-balances';

const METAMASK_URL = 'https://metamask.io/download/';
const isMetaMask = (wallet: { name: string }) => wallet.name.toLowerCase().includes('metamask');

/** One tappable row of a menu: 44px or taller, never a card inside the card. */
const ROW =
  'flex min-h-11 w-full items-center justify-between gap-3 rounded-input px-3 py-2 text-left text-body font-medium text-text hover:bg-surface-2 focus-visible:bg-surface-2 disabled:opacity-60';

/**
 * The wallet chip in the top bar. Not connected: "Connect", and a menu with QIE Wallet first, then MetaMask, then any other
 * wallet the browser announced; one that is not installed is a "Get …" link instead of a button that cannot work. Connected: the
 * shortened address with a network dot, and a menu with the full address and a copy button, the network, and Disconnect (or
 * Switch network). The menu itself is the shared overlay (components/ui/popover.tsx).
 */
export function WalletChip() {
  const net = useWalletConnection(); // the one wallet connection every screen reads
  const connectors = useWalletConnectors();
  const { connectAsync, isPending } = useConnect();
  const { disconnect } = net;
  const { stored } = useLocalWallet();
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
  const qieWallet = wallets.find(isQieWallet);
  const metaMask = wallets.find(isMetaMask);
  const others = wallets.filter((w) => w !== qieWallet && w !== metaMask);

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

  // A reload restores the last wallet: until it has, a quiet placeholder of the chip's size, never a flash of "Connect".
  if (net.settling) {
    return (
      <div
        role="status"
        aria-busy="true"
        className="inline-flex h-11 w-28 motion-safe:animate-pulse items-center rounded-full border border-border-strong bg-surface-2"
      >
        <span className="sr-only">Checking your wallet…</span>
      </div>
    );
  }
  if (!net.connected) {
    return (
      <Popover
        label="connect a wallet"
        align="right"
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
          <div className="space-y-1">
            <p className="t-eyebrow px-3 py-1 text-text-muted">Connect a wallet</p>
            <ul className="space-y-0.5">
              {[
                { name: 'QIE Wallet', wallet: qieWallet, url: QIE_WALLET_URL, first: true },
                { name: 'MetaMask', wallet: metaMask, url: METAMASK_URL, first: false },
              ].map((row) => (
                <li key={row.name}>
                  {row.wallet ? (
                    <button
                      type="button"
                      disabled={isPending}
                      onClick={() => void connect((row.wallet as { id: string }).id, close)}
                      className={ROW}
                    >
                      {row.name}
                      {row.first ? (
                        <span className="tw-chip bg-brand-50 text-brand-700">First choice</span>
                      ) : null}
                    </button>
                  ) : (
                    <a
                      href={row.url}
                      target="_blank"
                      rel="noreferrer noopener"
                      className={`${ROW} text-text-muted`}
                    >
                      Get {row.name}
                      <span className="text-caption">Not installed</span>
                    </a>
                  )}
                </li>
              ))}
              {others.map((wallet) => (
                <li key={wallet.id}>
                  <button
                    type="button"
                    disabled={isPending}
                    onClick={() => void connect(wallet.id, close)}
                    className={ROW}
                  >
                    {wallet.id === 'injected' ? 'Browser wallet' : wallet.name}
                  </button>
                </li>
              ))}
              {stored ? null : (
                <li>
                  <button
                    type="button"
                    onClick={() => {
                      close();
                      openWalletDialog('create');
                    }}
                    className={ROW}
                  >
                    Create a wallet for me
                  </button>
                </li>
              )}
              <li>
                <button
                  type="button"
                  onClick={() => {
                    close();
                    openWalletDialog('import');
                  }}
                  className={ROW}
                >
                  Import with recovery phrase
                </button>
              </li>{' '}
            </ul>
            {error ? (
              <p role="alert" className="px-3 py-1 text-caption text-danger-600">
                {error}
              </p>
            ) : null}
          </div>
        )}
      </Popover>
    );
  }

  return (
    <Popover
      label="wallet"
      align="right"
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
        <div className="space-y-1">
          <div className="px-3 py-2">
            <p className="t-eyebrow text-text-muted">Connected wallet</p>
            <div className="mt-1 flex items-center justify-between gap-2">
              <p className="min-w-0 break-all font-mono text-caption text-text">{net.address}</p>
              <CopyButton value={net.address ?? ''} label="wallet address" touch />
            </div>
          </div>
          {/* The same balances every screen shows (QIE and QUSDC), from the same shared hook. */}
          <div className="border-t border-border px-3 py-2">
            <WalletBalances variant="menu" />
          </div>
          <div className="flex min-h-11 items-center gap-2 border-t border-border px-3 py-2 text-body text-text">
            <span
              aria-hidden="true"
              className={`size-2 shrink-0 rounded-full ${net.onChain ? 'bg-success-600' : 'bg-warning-600'}`}
            />
            {net.onChain ? net.networkName : `Not on ${net.networkName}`}
          </div>
          {net.wrongNetwork ? (
            <button
              type="button"
              disabled={net.switching}
              onClick={() => void net.switchNetwork()}
              className={ROW}
            >
              Switch to {net.networkName}
            </button>
          ) : null}
          {net.error ? (
            <p role="alert" className="px-3 py-1 text-caption text-danger-600">
              {net.error}
            </p>
          ) : null}
          {net.isLocal ? (
            <div className="border-t border-border pt-2">
              <p className="t-caption px-3 py-1 text-text-muted">Tidewire Wallet</p>
              <button
                type="button"
                onClick={() => {
                  close();
                  openWalletDialog('backup');
                }}
                className={ROW}
              >
                Back up recovery phrase
              </button>
              <button
                type="button"
                onClick={() => {
                  lockWallet();
                  close();
                }}
                className={ROW}
              >
                Lock wallet
              </button>
            </div>
          ) : null}{' '}
          <div className="border-t border-border pt-2">
            <Button
              variant="secondary"
              className="lg:!h-11"
              onClick={() => {
                disconnect();
                close();
              }}
            >
              Disconnect
            </Button>
          </div>
        </div>
      )}
    </Popover>
  );
}
