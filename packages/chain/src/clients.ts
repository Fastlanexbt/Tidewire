import { defaultRpcUrls } from '@tidewire/config/chains';
import type { ChainId } from '@tidewire/config/chains';
import { createPublicClient, fallback, http } from 'viem';
import { chainFor } from './chains';

export interface PublicClientOptions {
  /** Overrides the default RPC list (for example from QIE_RPC_URLS). Order matters: first is preferred. */
  rpcUrls?: readonly string[];
}

/**
 * Read-only client over ALL configured RPCs with fallback (SYSTEM_ARCHITECTURE.md §4): each endpoint
 * retries twice with a 10 s timeout, then the next endpoint is tried. The app must never depend on
 * a single public RPC.
 */
export function publicClient(chainId: ChainId, options: PublicClientOptions = {}) {
  const urls = options.rpcUrls?.length ? options.rpcUrls : defaultRpcUrls(chainId);
  return createPublicClient({
    chain: chainFor(chainId),
    transport: fallback(
      urls.map((url) => http(url, { timeout: 10_000, retryCount: 2 })),
      { rank: false },
    ),
  });
}
