import { priceFeedAbi, priceFeedAddress, publicClient } from '@tidewire/chain';
import { decideQiePrice, estimateFeeUsd, gasUnitsFor } from '@tidewire/core';
import type { EstimateUnavailable, FeeAction, FeedReading } from '@tidewire/core';
import { isSupportedChainId } from '@tidewire/config';
import type { ChainId } from '@tidewire/config';

/**
 * The network-fee ESTIMATE in USD that review screens show (QIE_ECOSYSTEM.md §6). Display only; it never feeds a payment
 * amount. It reads the QIE price feed and the gas price from the chain, and the QIEDEX price of WQIE. decideQiePrice
 * (core) applies the source order: the QIE Oracle when fresh, otherwise the QIEDEX price (labelled), hidden only when
 * neither is available or when both are fresh and more than 5% apart. Nothing is ever guessed.
 */

/** WQIE on QIE Mainnet (QIE_ECOSYSTEM.md §4). Tokens are identified by address, never by symbol. */
export const WQIE_ADDRESS = '0x0087904d95bee9e5f24dc8852804b547981a9139';
export const QIEDEX_API = 'https://api.dex.qie.digital';

export type NetworkFeeResult =
  | {
      available: true;
      usd: { units: string; display: string };
      /** The QIE Oracle, or QIEDEX when the oracle was stale or unreadable (the screen says "price from QIEDEX"). */
      source: 'oracle' | 'qiedex';
      ageSeconds: number;
    }
  | { available: false; reason: EstimateUnavailable };

export interface NetworkFeeDeps {
  readFeed(chainId: number): Promise<FeedReading | null>;
  readDexPrice(): Promise<number | null>;
  readGasPrice(chainId: number): Promise<bigint | null>;
  nowSeconds(): number;
}

export async function estimateNetworkFee(
  deps: NetworkFeeDeps,
  input: { chainId: number; action: FeeAction; lines?: number; includeApproval?: boolean },
): Promise<NetworkFeeResult> {
  if (priceFeedAddress(input.chainId) === undefined) return { available: false, reason: 'no_feed' };
  const [feed, dexUsd, gasPriceWei] = await Promise.all([
    deps.readFeed(input.chainId).catch(() => null),
    deps.readDexPrice().catch(() => null),
    deps.readGasPrice(input.chainId).catch(() => null),
  ]);
  if (gasPriceWei === null || gasPriceWei <= 0n) return { available: false, reason: 'unavailable' };
  const price = decideQiePrice({ feed, dexUsd, nowSeconds: deps.nowSeconds() });
  if (!price.available) return { available: false, reason: price.reason };
  const estimate = estimateFeeUsd({
    gasUnits: gasUnitsFor(input.action, input.lines ?? 1, input.includeApproval ?? true),
    gasPriceWei,
    price,
  });
  return {
    available: true,
    usd: { units: estimate.usdUnits.toString(), display: estimate.display },
    source: price.source,
    ageSeconds: price.ageSeconds,
  };
}

/** The price of one QIE for the balance screens: `answer` is USD per QIE scaled by 10^decimals (decimal strings, never a float). */
export type QiePriceResult =
  | {
      available: true;
      answer: string;
      decimals: number;
      source: 'oracle' | 'qiedex';
      ageSeconds: number;
    }
  | { available: false; reason: EstimateUnavailable };

/**
 * The QIE price for DISPLAY (the total balance in dollars), by the same rules as the network-fee estimate (`decideQiePrice`): the
 * QIE Oracle when fresh and within 5% of QIEDEX, otherwise QIEDEX, otherwise nothing. Unlike the fee estimate it does not need a
 * price feed to exist on the chain: QIEDEX alone is enough.
 */
export async function readQiePrice(deps: NetworkFeeDeps, chainId: number): Promise<QiePriceResult> {
  const [feed, dexUsd] = await Promise.all([
    priceFeedAddress(chainId) === undefined ? null : deps.readFeed(chainId).catch(() => null),
    deps.readDexPrice().catch(() => null),
  ]);
  const price = decideQiePrice({ feed, dexUsd, nowSeconds: deps.nowSeconds() });
  if (!price.available) return { available: false, reason: price.reason };
  return {
    available: true,
    answer: price.answer.toString(),
    decimals: price.decimals,
    source: price.source,
    ageSeconds: price.ageSeconds,
  };
}

// ── the real readers, each cached briefly (the feed moves slowly; QIEDEX asks for 30 s) ─────────────

function cached<T>(ttlMs: number, load: () => Promise<T>): () => Promise<T> {
  let hit: { at: number; value: T } | undefined;
  return async () => {
    if (hit && Date.now() - hit.at < ttlMs) return hit.value;
    const value = await load();
    hit = { at: Date.now(), value };
    return value;
  };
}

export function realNetworkFeeDeps(
  rpcUrlsFor: (chainId: number) => readonly string[] | undefined,
): NetworkFeeDeps {
  const clientFor = (chainId: number) =>
    publicClient(chainId as ChainId, { rpcUrls: rpcUrlsFor(chainId) });
  const feedCache = new Map<number, () => Promise<FeedReading | null>>();
  const gasCache = new Map<number, () => Promise<bigint | null>>();
  const dex = cached(30_000, async () => {
    const res = await fetch(`${QIEDEX_API}/tokens`, { signal: AbortSignal.timeout(5_000) });
    if (!res.ok) return null;
    const body = (await res.json()) as {
      tokens?: { address?: string; priceUsd?: number | null }[];
    };
    const wqie = body.tokens?.find((t) => t.address?.toLowerCase() === WQIE_ADDRESS);
    return typeof wqie?.priceUsd === 'number' && wqie.priceUsd > 0 ? wqie.priceUsd : null;
  });
  return {
    readFeed(chainId) {
      if (!isSupportedChainId(chainId)) return Promise.resolve(null);
      let read = feedCache.get(chainId);
      if (!read) {
        read = cached(60_000, async () => {
          const address = priceFeedAddress(chainId);
          if (!address) return null;
          const client = clientFor(chainId);
          const [round, decimals] = await Promise.all([
            client.readContract({ address, abi: priceFeedAbi, functionName: 'latestRoundData' }),
            client.readContract({ address, abi: priceFeedAbi, functionName: 'decimals' }),
          ]);
          return {
            roundId: round[0],
            answer: round[1],
            decimals,
            updatedAt: Number(round[3]),
          };
        });
        feedCache.set(chainId, read);
      }
      return read();
    },
    readDexPrice: dex,
    readGasPrice(chainId) {
      let read = gasCache.get(chainId);
      if (!read) {
        read = cached(15_000, async () => clientFor(chainId).getGasPrice());
        gasCache.set(chainId, read);
      }
      return read();
    },
    nowSeconds: () => Math.floor(Date.now() / 1000),
  };
}
