'use client';

import { findDeployment } from '@tidewire/chain';
import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { erc20Abi } from 'viem';
import type { Hex, PublicClient } from 'viem';
import { usePublicClient } from 'wagmi';
import { api } from '@/lib/api-client';
import { appChainId } from '@/lib/wallet/app-chain';
import { useWalletConnection } from '@/lib/wallet/use-wallet-connection';
import { createPollingStore } from './polling-store';
import type { QiePriceView } from './format';
import { buildBalanceView } from './view';
import type { BalanceSnapshot, BalanceView } from './view';

/**
 * THE one place balances come from, for every screen of both account types (the Individual home card, Send, Swap, the Business
 * overview, payouts, the wallet chip menu). It follows the SAME wallet the chip shows (wagmi: QIE Wallet, MetaMask or the Tidewire
 * Wallet made in this browser); when none is connected it falls back to the account's own wallet, if it has one, and only when
 * there is neither is the view "disconnected".
 *
 * Balances are read straight from QIE (`getBalance` for QIE, `balanceOf` for QUSDC, with the token's own `decimals()`), through the
 * app's RPC. They load when a wallet connects, when its network changes, every 20 seconds, after `refreshWalletBalances()` (called by
 * a finished swap, send or payout) and on `refresh()`. The price of QIE comes from the server (`/api/v1/price/qie`: the QIE oracle
 * or QIEDEX, never a guess); with no reliable price the screens say "USD value unavailable".
 */

export const REFRESH_EVERY_MS = 20_000;
const PRICE_EVERY_MS = 60_000;

interface ReadContext {
  client: PublicClient;
  token: { address: Hex; decimals: number } | null;
}

async function readSnapshot(
  address: string,
  { client, token }: ReadContext,
): Promise<BalanceSnapshot> {
  const owner = address as Hex;
  const [qieWei, tokenRead] = await Promise.all([
    client.getBalance({ address: owner }),
    token
      ? Promise.all([
          client.readContract({
            address: token.address,
            abi: erc20Abi,
            functionName: 'balanceOf',
            args: [owner],
          }),
          // The contract's own decimals; the deployment record's only if the call fails.
          client
            .readContract({ address: token.address, abi: erc20Abi, functionName: 'decimals' })
            .catch(() => token.decimals),
        ])
      : null,
  ]);
  return {
    qieWei,
    tokenUnits: tokenRead ? tokenRead[0] : null,
    tokenDecimals: tokenRead ? Number(tokenRead[1]) : (token?.decimals ?? 6),
  };
}

/** The settlement token of this deployment's chain (a constant for the page's life: it comes from the build). */
const APP_TOKEN = findDeployment(appChainId())?.token;

/** True when `token` is this deployment's settlement token (the one the shared balances read). */
export const isAppToken = (token: string): boolean =>
  APP_TOKEN !== undefined && APP_TOKEN.address.toLowerCase() === token.toLowerCase();

const visible = () => typeof document === 'undefined' || !document.hidden;

const balanceStore = createPollingStore<BalanceSnapshot, ReadContext>({
  load: readSnapshot,
  intervalMs: REFRESH_EVERY_MS,
  isActive: visible,
});

interface PriceAnswer {
  available: boolean;
  answer?: string;
  decimals?: number;
}
const priceStore = createPollingStore<QiePriceView | null, void>({
  async load() {
    const body = await api.get<PriceAnswer>('/api/v1/price/qie');
    return body.available && body.answer !== undefined && body.decimals !== undefined
      ? { answer: BigInt(body.answer), decimals: body.decimals }
      : null;
  },
  intervalMs: PRICE_EVERY_MS,
  isActive: visible,
});

/** Re-read every balance that is on screen now. Call it after a swap, send or payout finishes. */
export function refreshWalletBalances(): void {
  void balanceStore.refresh();
  void priceStore.refresh();
}

export interface WalletBalances {
  view: BalanceView;
  /** The wallet these balances are of (the connected one, else the account's linked one); null with neither. */
  address: string | null;
  /** A wallet is connected in this browser: exactly the chip's rule. */
  connected: boolean;
  /** The connected wallet is on another network than QIE Mainnet: the screens offer "Switch to QIE Mainnet". */
  wrongNetwork: boolean;
  networkName: string;
  switching: boolean;
  switchNetwork: () => Promise<void>;
  /** The raw numbers, for screens that do arithmetic with them (Max, "not enough QIE"); null until the first read. */
  snapshot: BalanceSnapshot | null;
  tokenSymbol: string;
  refresh: () => void;
}

export function useWalletBalances(
  options: { fallbackAddress?: string | null } = {},
): WalletBalances {
  // The wallet connection is read in ONE place (useWalletConnection); this hook only adds the balances of that wallet.
  const connection = useWalletConnection();
  const { connected, settling: connecting, chainId } = connection;
  const chain = appChainId();
  const client = usePublicClient({ chainId: chain }) as PublicClient | undefined;
  const tokenSymbol = APP_TOKEN?.symbol ?? 'QUSDC';

  // Until the page has hydrated every balance screen draws a skeleton (the server cannot know the wallet): no wrong first paint.
  const fallback = connecting ? null : (options.fallbackAddress ?? null);
  const address = connected ? (connection.address as string) : fallback;
  const source = connected ? 'connected' : fallback ? 'linked' : null;
  const key = address ? address.toLowerCase() : null;

  const subscribeBalances = useCallback(
    (listener: () => void) =>
      key && client
        ? balanceStore.subscribe(
            key,
            {
              client,
              token: APP_TOKEN
                ? { address: APP_TOKEN.address, decimals: APP_TOKEN.decimals }
                : null,
            },
            listener,
          )
        : () => undefined,
    [key, client],
  );
  const balances = useSyncExternalStore(
    subscribeBalances,
    () => (key ? balanceStore.get(key) : undefined),
    () => undefined,
  );
  const subscribePrice = useCallback(
    (listener: () => void) =>
      key ? priceStore.subscribe('qie', undefined, listener) : () => undefined,
    [key],
  );
  const price = useSyncExternalStore(
    subscribePrice,
    () => (key ? priceStore.get('qie') : undefined),
    () => undefined,
  );

  // A wallet that moves to another network is read again at once.
  useEffect(() => {
    if (key && connected) void balanceStore.refresh(key);
  }, [key, connected, chainId]);

  const view = buildBalanceView({
    address,
    source,
    connecting,
    balances,
    price,
    tokenSymbol,
    tokenDecimals: APP_TOKEN?.decimals ?? 6,
  });
  const refresh = useCallback(() => {
    if (key) void balanceStore.refresh(key);
    void priceStore.refresh();
  }, [key]);

  return {
    view,
    address,
    connected,
    wrongNetwork: connection.wrongNetwork,
    networkName: connection.networkName,
    switching: connection.switching,
    switchNetwork: connection.switchNetwork,
    snapshot: balances?.status === 'ready' ? balances.value : null,
    tokenSymbol,
    refresh,
  };
}
