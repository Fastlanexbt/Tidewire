import { MemoryRateLimiter, systemClock } from '@tidewire/core';
import type {
  ChallengeSite,
  FeeAction,
  Clock,
  PayoutConfig,
  RateLimiter,
  RateResult,
  RateRule,
} from '@tidewire/core';
import { authDb } from '@tidewire/core/system';
import { createTransport } from '@tidewire/email';
import type { EmailTransport } from '@tidewire/email';
import type { PrismaClient } from '@tidewire/db';
import { Ratelimit } from '@upstash/ratelimit';
import { defaultRpcUrls } from '@tidewire/config';
import { Redis } from '@upstash/redis';
import { getAuth } from '../auth';
import type { Auth } from '../auth';
import { estimateNetworkFee, readQiePrice, realNetworkFeeDeps } from '../chain/network-fee';
import type { NetworkFeeResult } from '../chain/network-fee';
import { createPayWithQie } from '../chain/pay-with-qie';
import type { PayWithQieResult } from '../chain/pay-with-qie';
import { createSwapPlanner } from '../chain/swap';
import type { QiePriceResult } from '../chain/network-fee';
import type { SwapResult } from '../chain/swap';
import { readPayoutConfig } from '../chain/payout-config';
import { webEnv } from '../env';
import { confirmBatchNow, confirmPaymentNow, syncForStatusPoll } from '../sync';
import type { BatchConfirmation, PaymentConfirmation } from '@tidewire/core/sync';

/** Everything the route toolkit needs, injected so tests can run the real handlers on the test database. */
export interface ApiDeps {
  auth: Auth;
  db: PrismaClient;
  clock: Clock;
  rateLimiter: RateLimiter;
  /** Public origin of the app, used for the CSRF origin check. */
  appUrl: string;
  /** The chain this deployment runs on (1990 in production, 31337 locally). */
  chainId: number;
  logger: { error(line: string): void };
  /** Sends email (invoices). console in development, Resend in production, memory in tests. */
  mailer: EmailTransport;
  /** The router, token and live payout fee for `chainId` (read from the chain; tests pass a fixed value). */
  payoutConfig(): Promise<PayoutConfig>;
  /** The network-fee estimate in USD for an action (hidden, with a reason, when the QIE price feed cannot be trusted). */
  networkFee(input: { action: FeeAction; lines?: number }): Promise<NetworkFeeResult>;
  /** The price of one QIE (oracle or QIEDEX), for the dollar total on the balance screens. */
  qiePrice(): Promise<QiePriceResult>;
  /** Pay with QIE: the swap a payer short of QUSDC can sign (or why not). The token and router are Tidewire's, never the browser's. */
  payWithQie(input: { amountOutUnits: bigint; payer: string }): Promise<PayWithQieResult>;
  /** The swap page: QIE to a token or a token to QIE (exact input) for the signed-in person's own wallet, or why not. */
  swapPlan(input: {
    from: string;
    to: string;
    amountInUnits: bigint;
    wallet: string;
    slippageBps?: number | undefined;
  }): Promise<SwapResult>;
  /**
   * A short payment sync for the public status poll (production has no always-on worker). Never throws; optional so
   * tests that do not exercise it need not provide one.
   */
  syncForStatus?(): Promise<void>;
  /**
   * The fast confirmation: reads a payment's (or batch's) reported transaction from the chain and, once it is
   * `CONFIRMATIONS` blocks deep, applies its router events through the indexer's entry point. Null when nothing can be read.
   * The caller authorizes first. Optional so tests that do not exercise it need not provide one.
   */
  confirmPayment?(paymentId: string): Promise<PaymentConfirmation | null>;
  confirmBatch?(batchId: string): Promise<BatchConfirmation | null>;
}

/** Shared by every route: the host, URL and chain that wallet challenges are issued for. */
export function challengeSite(deps: Pick<ApiDeps, 'appUrl' | 'chainId'>): ChallengeSite {
  return { domain: new URL(deps.appUrl).host, uri: deps.appUrl, chainId: deps.chainId };
}

/** Production limiter: Upstash Redis, shared by every instance. */
function upstashLimiter(url: string, token: string): RateLimiter {
  const redis = new Redis({ url, token });
  const cache = new Map<string, Ratelimit>();
  return {
    async check(key: string, rule: RateRule): Promise<RateResult> {
      const id = `${rule.limit}/${rule.windowSeconds}`;
      let limiter = cache.get(id);
      if (!limiter) {
        limiter = new Ratelimit({
          redis,
          limiter: Ratelimit.fixedWindow(rule.limit, `${rule.windowSeconds} s`),
          prefix: 'tidewire:rl',
        });
        cache.set(id, limiter);
      }
      const result = await limiter.limit(key);
      return {
        allowed: result.success,
        remaining: result.remaining,
        retryAfterSeconds: Math.max(1, Math.ceil((result.reset - Date.now()) / 1000)),
      };
    },
  };
}

let defaults: ApiDeps | undefined;
let override: ApiDeps | undefined;

export function getApiDeps(): ApiDeps {
  if (override) return override;
  if (!defaults) {
    const { server } = webEnv();
    const feeChainId = server.FEE_ESTIMATE_CHAIN_ID ?? server.CHAIN_ID;
    const feeDeps = realNetworkFeeDeps((chainId) =>
      chainId === server.CHAIN_ID ? server.QIE_RPC_URLS : defaultRpcUrls(chainId as 1990 | 31337),
    );
    defaults = {
      auth: getAuth(),
      db: authDb(),
      clock: systemClock,
      rateLimiter:
        server.UPSTASH_REDIS_REST_URL && server.UPSTASH_REDIS_REST_TOKEN
          ? upstashLimiter(server.UPSTASH_REDIS_REST_URL, server.UPSTASH_REDIS_REST_TOKEN)
          : new MemoryRateLimiter(systemClock),
      appUrl: server.APP_URL,
      chainId: server.CHAIN_ID,
      logger: { error: (line) => console.error(line) },
      mailer: createTransport(server),
      payoutConfig: () => readPayoutConfig(server.CHAIN_ID, server.QIE_RPC_URLS),
      networkFee: (input) => estimateNetworkFee(feeDeps, { chainId: feeChainId, ...input }),
      qiePrice: () => readQiePrice(feeDeps, feeChainId),
      payWithQie: createPayWithQie({
        apiUrl: server.QIEDEX_API_URL,
        routerOverride: server.QIEDEX_ROUTER,
        chainId: server.CHAIN_ID,
        token: async () => (await readPayoutConfig(server.CHAIN_ID, server.QIE_RPC_URLS)).token,
      }),
      swapPlan: createSwapPlanner({
        apiUrl: server.QIEDEX_API_URL,
        routerOverride: server.QIEDEX_ROUTER,
        chainId: server.CHAIN_ID,
        token: async () => (await readPayoutConfig(server.CHAIN_ID, server.QIE_RPC_URLS)).token,
      }),
      syncForStatus: syncForStatusPoll,
      confirmPayment: confirmPaymentNow,
      confirmBatch: confirmBatchNow,
    };
  }
  return defaults;
}

/** Tests only: replaces the dependencies (pass `undefined` to restore the defaults). */
export function overrideApiDeps(deps: ApiDeps | undefined): void {
  if (process.env.NODE_ENV === 'production') throw new Error('overrideApiDeps is for tests only');
  override = deps;
}
