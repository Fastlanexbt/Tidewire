import { randomUUID } from 'node:crypto';
import { MemoryRateLimiter } from '@tidewire/core';
import type { PayoutConfig } from '@tidewire/core';
import { FakeClock } from '@tidewire/core/testing';
import { createTestDb, uid } from '@tidewire/db/testing';
import { memoryTransport } from '@tidewire/email';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { overrideApiDeps } from '@/lib/api';
import type { ApiDeps } from '@/lib/api';
import { createAuth } from '@/lib/auth/create-auth';

/**
 * Integration harness: the REAL route handlers and a REAL Better Auth instance on the TEST database, with an
 * in-memory mailbox and a controllable clock. Nothing here touches DATABASE_URL (createTestDb refuses to).
 */

export const APP_URL = 'http://localhost:3000';
export const CHAIN_ID = 31337;

/** The local deployment (addresses.ts) with a 0.25% payout fee, so fee math is visible in tests. */
export const TEST_PAYOUT_CONFIG: PayoutConfig = {
  chainId: CHAIN_ID,
  router: '0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512',
  token: { address: '0x5FbDB2315678afecb367f032d93F642f64180aa3', symbol: 'mQUSDC', decimals: 6 },
  payoutFeeBps: 25,
  collectionFeeBps: 50,
};

export interface Harness {
  deps: ApiDeps;
  clock: FakeClock;
  mailbox: ReturnType<typeof memoryTransport>;
  /** Lines the toolkit logged for server errors (request id and message only). */
  logs: string[];
  db: ApiDeps['db'];
  auth: ApiDeps['auth'];
}

export function createHarness(overrides: Partial<ApiDeps> = {}): Harness {
  const db = createTestDb();
  const mailbox = memoryTransport();
  const clock = new FakeClock(new Date());
  const logs: string[] = [];
  const auth = createAuth({
    db,
    secret: 'test-secret-test-secret-test-secret-0123456789',
    baseURL: APP_URL,
    transport: mailbox,
    production: false,
    rateLimit: false, // the toolkit's own limiter is what these tests exercise
  });
  const deps: ApiDeps = {
    auth,
    db,
    clock,
    rateLimiter: new MemoryRateLimiter(clock),
    appUrl: APP_URL,
    chainId: CHAIN_ID,
    logger: { error: (line) => logs.push(line) },
    payoutConfig: async () => TEST_PAYOUT_CONFIG,
    mailer: mailbox,
    networkFee: async () => ({ available: false, reason: 'no_feed' }),
    qiePrice: async () => ({ available: false, reason: 'unavailable' }),
    payWithQie: async () => ({
      available: false,
      reason: 'not_configured',
      message: 'not configured in tests',
    }),
    swapPlan: async () => ({
      available: false,
      reason: 'not_configured',
      message: 'not configured in tests',
    }),
    ...overrides,
  };
  overrideApiDeps(deps);
  return { deps, clock, mailbox, db, auth, logs };
}

export async function closeHarness(h: Harness): Promise<void> {
  overrideApiDeps(undefined);
  await h.db.$disconnect();
}

type RouteFn = (
  req: Request,
  route?: { params?: Promise<Record<string, string | string[] | undefined>> },
) => Promise<Response>;

export interface CallOptions {
  method?: string;
  body?: unknown;
  cookie?: string;
  headers?: Record<string, string>;
  params?: Record<string, string>;
  /** Defaults to a fresh address per call so rate limits do not leak between tests. */
  ip?: string;
  origin?: string | null;
}

let ipCounter = 0;
export const freshIp = (): string =>
  `10.${(ipCounter >> 16) & 255}.${(ipCounter >> 8) & 255}.${++ipCounter & 255}`;

/** Calls a route handler with a real Request and returns the response with its parsed JSON. */
export async function call(route: RouteFn, path: string, opts: CallOptions = {}) {
  const headers: Record<string, string> = {
    'x-forwarded-for': opts.ip ?? freshIp(),
    ...(opts.body !== undefined ? { 'content-type': 'application/json' } : {}),
    ...(opts.origin === null ? {} : { origin: opts.origin ?? APP_URL }),
    ...(opts.cookie ? { cookie: opts.cookie } : {}),
    ...opts.headers,
  };
  const req = new Request(`${APP_URL}${path}`, {
    method: opts.method ?? (opts.body !== undefined ? 'POST' : 'GET'),
    headers,
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
  const res = await route(req, { params: Promise.resolve(opts.params ?? {}) });
  const text = await res.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  return { res, status: res.status, json: json as Record<string, any>, headers: res.headers }; // eslint-disable-line @typescript-eslint/no-explicit-any
}

/** `name=value; name2=value2` from a response's Set-Cookie headers (what a browser would send back). */
export function cookieFrom(res: Response): string {
  return res.headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .filter((c): c is string => !!c && !c.endsWith('='))
    .join('; ');
}

export const uniqueEmail = (label = 'user'): string => `${uid(label)}@tidewire.test`;
export const uniqueHandle = (): string => uid('h').replace(/-/g, '_').toLowerCase().slice(0, 18);
export const GOOD_PASSWORD = 'violet-harbor-lantern-42';

/** A throwaway wallet (random key, never reused, never a real fund). */
export const newWallet = () => privateKeyToAccount(generatePrivateKey());

export const uuid = (): string => randomUUID();
