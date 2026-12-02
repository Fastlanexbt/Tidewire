import { defaultRpcUrls } from '@tidewire/config/chains';
import type { ChainId } from '@tidewire/config/chains';
import { createPublicClient, custom, http } from 'viem';
import type { EIP1193RequestFn } from 'viem';
import { chainFor } from './chains';

export interface PublicClientOptions {
  /** Overrides the default RPC list (for example from QIE_RPC_URLS). Order matters: first is preferred. */
  rpcUrls?: readonly string[];
  /** How long one attempt on one endpoint may take before the next endpoint is tried. Default 8 s. */
  attemptTimeoutMs?: number;
}

/** An endpoint that failed is tried LAST for this long (module-level, so every client in the process shares it). */
export const RPC_SICK_FOR_MS = 60_000;
const DEFAULT_ATTEMPT_TIMEOUT_MS = 8_000;

const lastFailureAt = new Map<string, number>();

/** The configured order, except that endpoints which failed within the last minute move to the back (order kept inside each group). */
export function orderByHealth(urls: readonly string[], now: number): string[] {
  const sick = (url: string) => now - (lastFailureAt.get(url) ?? -Infinity) < RPC_SICK_FOR_MS;
  return [...urls.filter((u) => !sick(u)), ...urls.filter(sick)];
}

/** Tests only: forget which endpoints failed. */
export function forgetRpcFailures(): void {
  lastFailureAt.clear();
}

/**
 * One request over ALL the endpoints: each is tried once (a bounded timeout), in health order, and the first answer wins.
 * viem's own `fallback` retries every endpoint 2 more times and always starts from the first one, so a dead first endpoint
 * (it happens on QIE's public RPCs) cost about 30 s on EVERY call, which was enough to hold a 60 s serverless function
 * hostage on a single chain read. Here a dead endpoint costs one timeout, then is skipped for a minute. When every endpoint
 * fails, the FIRST error is thrown (it is the preferred endpoint's, and the most informative: for example a revert).
 */
function healthOrderedTransport(urls: readonly string[], attemptTimeoutMs: number) {
  const endpoints = new Map(
    urls.map((url) => [url, http(url, { timeout: attemptTimeoutMs, retryCount: 0 })] as const),
  );
  // The returned value is whatever the node answered; viem types it per method, which a generic wrapper cannot express.
  const request = (async (args: Parameters<EIP1193RequestFn>[0]): Promise<unknown> => {
    let first: unknown;
    let failed = false;
    for (const url of orderByHealth(urls, Date.now())) {
      const endpoint = endpoints.get(url);
      if (!endpoint) continue;
      try {
        const answer = await endpoint({ retryCount: 0 }).request(args);
        lastFailureAt.delete(url);
        return answer;
      } catch (error) {
        lastFailureAt.set(url, Date.now());
        if (!failed) first = error;
        failed = true;
      }
    }
    throw first ?? new Error('No RPC endpoint is configured');
  }) as unknown as EIP1193RequestFn;
  return custom({ request }, { retryCount: 0 });
}

/**
 * Read-only client over ALL configured RPCs with fallback (SYSTEM_ARCHITECTURE.md §4): every endpoint is tried once, in
 * health order, with an 8 s timeout. The app must never depend on a single public RPC.
 */
export function publicClient(chainId: ChainId, options: PublicClientOptions = {}) {
  const urls = options.rpcUrls?.length ? options.rpcUrls : defaultRpcUrls(chainId);
  return createPublicClient({
    chain: chainFor(chainId),
    transport: healthOrderedTransport(urls, options.attemptTimeoutMs ?? DEFAULT_ATTEMPT_TIMEOUT_MS),
  });
}
