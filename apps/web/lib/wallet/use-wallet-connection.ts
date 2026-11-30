'use client';

import { useCallback, useSyncExternalStore } from 'react';
import { useAccount, useConfig, useDisconnect } from 'wagmi';
import { appChainId, appChainParams } from './app-chain';
import { deriveConnection } from './connection';
import { LOCAL_WALLET_RDNS } from './local/announce';
import {
  getServerSwitchState,
  getSwitchState,
  requestSwitchToApp,
  subscribeSwitchState,
} from './network-switch';
import { isRestored, subscribeRestored } from './restore';
import type { Eip1193Provider } from './switch-chain';
import { useHydrated } from './use-wallet-connectors';

/**
 * THE source of truth for "is a wallet connected" in the whole app: the wallet chip, the balance card, Send, Receive, Swap,
 * History, the Business overview, payouts, settings, onboarding and the public pay pages all read this and nothing else. It
 * follows the wagmi connection (one per browser: QIE Wallet, MetaMask, Rabby, Coinbase, WalletConnect, any injected wallet, and
 * the Tidewire Wallet made in this browser; wagmi restores it on reload) and turns it into a `Connection` (connection.ts).
 *
 * `switchNetwork()` asks the wallet to move to QIE Mainnet (or add it); `switching` and `error` are shared by every caller.
 */
export function useWalletConnection() {
  const hydrated = useHydrated();
  const config = useConfig();
  const restored = useSyncExternalStore(
    (listener) => subscribeRestored(config, listener),
    () => isRestored(config),
    () => false,
  );
  const { address, chainId, status, connector } = useAccount();
  const { disconnect } = useDisconnect();
  const connection = deriveConnection({
    hydrated,
    restored,
    status,
    address,
    chainId,
    appChainId: appChainId(),
  });
  const swap = useSyncExternalStore(subscribeSwitchState, getSwitchState, getServerSwitchState);

  const switchNetwork = useCallback(async () => {
    if (!connector) return;
    await requestSwitchToApp(async () => (await connector.getProvider()) as Eip1193Provider);
  }, [connector]);

  return {
    ...connection,
    /** wagmi's own status. Only the connect button's state machine needs it (it draws "Connecting…" for the wallet being picked). */
    status,
    /** The wallet's name ("QIE Wallet", "MetaMask", "Tidewire Wallet"), when one is connected. */
    walletName: connection.connected ? connector?.name : undefined,
    /** The wallet is the one made in this browser (Tidewire Wallet). */
    isLocal: connection.connected && connector?.id === LOCAL_WALLET_RDNS,
    connector,
    networkName: appChainParams().name,
    switching: swap.switching,
    error: swap.error,
    switchNetwork,
    disconnect,
  };
}

export type WalletConnection = ReturnType<typeof useWalletConnection>;
