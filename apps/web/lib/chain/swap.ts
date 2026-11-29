import { qiedexRouter } from '@tidewire/chain';
import { planSwap, QiedexClient } from '@tidewire/core';
import type { SwapPlan, VerifiedList } from '@tidewire/core';

/** What `GET /api/v1/swap/plan` answers: the plan, or `not_configured` when there is no QIEDEX on this network. */
export type SwapResult = SwapPlan | { available: false; reason: 'not_configured'; message: string };

export interface SwapDeps {
  /** The QIEDEX API base URL (undefined: the real one). */
  apiUrl?: string;
  /** Local development only: the mock router. Ignored where a real router is known (mainnet). */
  routerOverride?: string;
  /** The settlement token on this chain (from the deployment record). */
  token: () => Promise<{ address: string; symbol: string; decimals: number }>;
  chainId: number;
  now?: () => number;
  fetchImpl?: typeof fetch;
}

const VERIFIED_TTL_MS = 10 * 60_000;

/**
 * The server side of the swap page. The tokens, the router and the destination wallet are never taken from the browser: it says
 * which pair, how much and which wallet it is; the rest is Tidewire's own record of the chain, checked against what QIEDEX sends
 * back (see `planSwap`).
 */
export function createSwapPlanner(deps: SwapDeps) {
  const client = new QiedexClient({ baseUrl: deps.apiUrl, fetch: deps.fetchImpl });
  const now = deps.now ?? Date.now;
  let verified: { at: number; list: VerifiedList } | undefined;
  // QIEDEX asks to be called sparingly: the verified list barely changes, so it is cached for ten minutes.
  const cachedClient = {
    quote: client.quote.bind(client),
    swap: client.swap.bind(client),
    async verifiedTokens(): Promise<VerifiedList> {
      if (verified && now() - verified.at < VERIFIED_TTL_MS) return verified.list;
      const list = await client.verifiedTokens();
      verified = { at: now(), list };
      return list;
    },
  };

  return async (input: {
    from: string;
    to: string;
    amountInUnits: bigint;
    wallet: string;
    slippageBps?: number;
  }): Promise<SwapResult> => {
    const router = qiedexRouter(deps.chainId) ?? deps.routerOverride;
    // A mainnet router is built in; elsewhere (local) there is no QIEDEX unless a mock was named on purpose.
    const hasDex =
      qiedexRouter(deps.chainId) !== undefined ||
      (deps.apiUrl !== undefined && router !== undefined);
    if (!hasDex || router === undefined) {
      return {
        available: false,
        reason: 'not_configured',
        message: 'Swapping is not available on this network.',
      };
    }
    return planSwap(cachedClient, {
      from: input.from,
      to: input.to,
      amountInUnits: input.amountInUnits,
      wallet: input.wallet,
      slippageBps: input.slippageBps,
      chainId: deps.chainId,
      settlement: await deps.token(),
      router,
      nowSeconds: Math.floor(now() / 1000),
    });
  };
}
