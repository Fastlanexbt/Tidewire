import { DomainError } from '@tidewire/core';
import type { PayoutConfig } from '@tidewire/core';
import { findDeployment, publicClient, tidewireRouterAbi } from '@tidewire/chain';
import { isSupportedChainId } from '@tidewire/config';

/** 503: the chain (or its deployment record) cannot be reached right now. The message is safe to show. */
export class ChainUnavailableError extends DomainError {
  constructor(message = 'QIE is not reachable right now. Try again in a moment.') {
    super('chain_unavailable', message, 503);
  }
}

const TTL_MS = 60_000;
const cache = new Map<number, { at: number; value: PayoutConfig }>();

/**
 * The router, the settlement token and the LIVE payout fee for a chain (PAYMENT_ENGINE.md §4.2: "fee quote from
 * contract config, cached 60 s from payoutFeeBps()"). Addresses come from the generated addresses.ts, never from
 * the environment. If the fee cannot be read the quote fails rather than guessing a number.
 */
export async function readPayoutConfig(
  chainId: number,
  rpcUrls?: readonly string[],
  now: () => number = Date.now,
): Promise<PayoutConfig> {
  const hit = cache.get(chainId);
  if (hit && now() - hit.at < TTL_MS) return hit.value;

  const deployment = isSupportedChainId(chainId) ? findDeployment(chainId) : undefined;
  if (!deployment) {
    throw new ChainUnavailableError('Payments are not available on this network yet.');
  }
  let payoutFeeBps: number;
  let collectionFeeBps: number;
  try {
    const client = publicClient(chainId as 1990 | 31337, { rpcUrls });
    const read = async (functionName: 'payoutFeeBps' | 'collectionFeeBps') =>
      Number(
        await client.readContract({
          address: deployment.router,
          abi: tidewireRouterAbi,
          functionName,
        }),
      );
    [payoutFeeBps, collectionFeeBps] = await Promise.all([
      read('payoutFeeBps'),
      read('collectionFeeBps'),
    ]);
  } catch {
    throw new ChainUnavailableError();
  }
  const value: PayoutConfig = {
    chainId,
    router: deployment.router,
    token: {
      address: deployment.token.address,
      symbol: deployment.token.symbol,
      decimals: deployment.token.decimals,
    },
    payoutFeeBps,
    collectionFeeBps,
  };
  cache.set(chainId, { at: now(), value });
  return value;
}

/** Tests only. */
export function clearPayoutConfigCache(): void {
  cache.clear();
}
