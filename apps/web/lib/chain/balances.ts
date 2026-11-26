import { findDeployment, publicClient } from '@tidewire/chain';
import type { ChainId } from '@tidewire/config';
import { isSupportedChainId } from '@tidewire/config';
import { erc20Abi } from 'viem';

export interface WalletBalances {
  /** The settlement token (QUSDC; mQUSDC locally) in base units. A string: money is never a JSON number. */
  qusdcUnits: string;
  /** The network-fee coin (QIE) in its smallest unit. */
  nativeWei: string;
}

const TTL_MS = 15_000;
const cache = new Map<string, { at: number; value: WalletBalances | null }>();

/**
 * Reads a wallet's balances on chain (API_SPECIFICATION §3, "15 s cache"). Returns `null` when the balance
 * cannot be read (no deployment recorded for the chain yet, or every RPC failed). The UI then says
 * "unavailable"; it must never show a made-up zero.
 */
export async function readBalances(
  chainId: number,
  address: string,
  rpcUrls?: readonly string[],
  now: () => number = Date.now,
): Promise<WalletBalances | null> {
  if (!isSupportedChainId(chainId)) return null;
  const deployment = findDeployment(chainId);
  if (!deployment) return null;

  const key = `${chainId}:${address.toLowerCase()}`;
  const hit = cache.get(key);
  if (hit && now() - hit.at < TTL_MS) return hit.value;

  let value: WalletBalances | null = null;
  try {
    const client = publicClient(chainId as ChainId, { rpcUrls });
    const [token, native] = await Promise.all([
      client.readContract({
        address: deployment.token.address,
        abi: erc20Abi,
        functionName: 'balanceOf',
        args: [address as `0x${string}`],
      }),
      client.getBalance({ address: address as `0x${string}` }),
    ]);
    value = { qusdcUnits: token.toString(), nativeWei: native.toString() };
  } catch {
    value = null; // an RPC outage is not "zero"
  }
  cache.set(key, { at: now(), value });
  return value;
}

/** Tests only. */
export function clearBalanceCache(): void {
  cache.clear();
}
