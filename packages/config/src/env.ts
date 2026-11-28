import { z } from 'zod';
import {
  defaultRpcUrls,
  isSupportedChainId,
  MAX_GETLOGS_RANGE,
  QIE_MAINNET_CHAIN_ID,
} from './chains';
import type { ChainId } from './chains';

/**
 * Environment validation (CLAUDE.md "Environment variables").
 *
 * - `webServerEnvSchema`: the web app's server-side variables.
 * - `workerEnvSchema`: everything the web app has PLUS the worker-only gas-drip key.
 *   `GAS_DRIP_PRIVATE_KEY` is deliberately NOT part of the web schema (ADR-005).
 * - `clientEnvSchema`: NEXT_PUBLIC_* only. Never put a secret here.
 *
 * Errors name the variables and the problem. They never include the values.
 */

export type RawEnv = Record<string, string | undefined>;

// A missing value reads "is required but missing"; anything else falls back to zod's message.
const req = {
  error: (iss: { input?: unknown }) =>
    iss.input === undefined ? 'is required but missing' : undefined,
};

const postgresUrl = z
  .string(req)
  .refine((v) => /^postgres(ql)?:\/\/\S+$/.test(v), 'must be a postgres:// or postgresql:// URL');

const boolFlag = (fallback: 'true' | 'false') =>
  z
    .enum(['true', 'false'], { error: 'must be exactly "true" or "false"' })
    .default(fallback)
    .transform((v) => v === 'true');

const positiveInt = (name: string, fallback: number, min: number, max?: number) => {
  let schema = z.coerce
    .number({ error: `${name} must be a number` })
    .int()
    .min(min);
  if (max !== undefined) schema = schema.max(max, `must be at most ${max}`);
  return schema.default(fallback);
};

const chainIdSchema = z.coerce
  .number({ error: 'must be a number' })
  .refine(isSupportedChainId, 'must be 31337 (local Hardhat) or 1990 (QIE Mainnet)')
  .transform((v) => v as ChainId)
  .default(31337);

const base32Bytes = z.string(req).refine((v) => {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(v)) return false;
  return Buffer.from(v, 'base64').length === 32;
}, 'must be 32 random bytes encoded as base64 (see .env.example)');

const rpcUrlList = z
  .string()
  .transform((v) =>
    v
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  )
  .refine(
    (list) => list.length > 0 && list.every((u) => /^https?:\/\/\S+$/.test(u)),
    'must be a comma-separated list of http(s) URLs',
  );

const sharedShape = {
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  APP_URL: z.url().default('http://localhost:3000'),
  DATABASE_URL: postgresUrl,
  TEST_DATABASE_URL: postgresUrl.optional(),
  BETTER_AUTH_SECRET: z.string(req).min(32, 'must be at least 32 characters (see .env.example)'),
  BETTER_AUTH_URL: z.url().optional(),
  EMAIL_TRANSPORT: z
    .enum(['console', 'resend', 'smtp'], { error: 'must be "console", "resend" or "smtp"' })
    .default('console'),
  RESEND_API_KEY: z.string().min(1).optional(),
  EMAIL_FROM: z.string().min(3).optional(),
  /** EMAIL_TRANSPORT=smtp: the mail server (for example smtp.gmail.com), its port (465 = implicit TLS), and the login. */
  SMTP_HOST: z.string().min(1).optional(),
  SMTP_PORT: z.coerce
    .number({ error: 'must be a number' })
    .int()
    .min(1)
    .max(65535, 'must be a port number (1 to 65535)')
    .optional(),
  SMTP_USER: z.string().min(1).optional(),
  SMTP_PASSWORD: z.string().min(1).optional(),
  DEV_TEST_WALLET_ENABLED: boolFlag('false'),
  DATA_ENCRYPTION_KEY: base32Bytes,
  CHAIN_ID: chainIdSchema,
  QIE_RPC_URLS: rpcUrlList.optional(),
  /** Which chain's gas price and price feed the network-fee ESTIMATE reads. Default: CHAIN_ID. Set 1990 on a local machine to preview what mainnet shows (the local chain has no price feed). */
  FEE_ESTIMATE_CHAIN_ID: z.optional(
    z.coerce
      .number()
      .refine(isSupportedChainId, 'must be 31337 (local Hardhat) or 1990 (QIE Mainnet)')
      .transform((v) => v as ChainId),
  ),
  /** The QIEDEX API (default https://api.dex.qie.digital). A local setup points it at the mock QIEDEX (`node scripts/mock-qiedex.mjs`). */
  QIEDEX_API_URL: z.url().optional(),
  /** The QIEDEX router a swap must go through. Mainnet's is built in; this names a local mock and is ignored on chain 1990. */
  QIEDEX_ROUTER: z
    .string()
    .regex(/^0x[0-9a-fA-F]{40}$/, 'must be an 0x address')
    .optional(),
  CONFIRMATIONS: positiveInt('CONFIRMATIONS', 3, 1),
  INDEXER_POLL_MS: positiveInt('INDEXER_POLL_MS', 3000, 250),
  INDEXER_MAX_RANGE: positiveInt('INDEXER_MAX_RANGE', 2000, 1, MAX_GETLOGS_RANGE),
  SENTRY_DSN: z.url().optional(),
  UPSTASH_REDIS_REST_URL: z.url().optional(),
  UPSTASH_REDIS_REST_TOKEN: z.string().min(1).optional(),
  MAINTENANCE_MODE: boolFlag('false'),
  /**
   * Protects /api/internal/sync (Authorization: Bearer <CRON_SECRET>). Vercel's own cron sends the same header when the
   * project has this variable. At least 32 random characters. REQUIRED in production.
   */
  CRON_SECRET: z
    .string()
    .min(32, 'must be at least 32 characters (use a long random string)')
    .optional(),
  /** Set by Vercel itself ("1"); never set by hand. It makes LOCAL_PRODUCTION_CHECK inert. */
  VERCEL: z.string().optional(),
  /**
   * LOCAL machine only: lets `next start` run a production build against the local chain and dev database to check
   * headers, the CSP and the wallet flow. Ignored (and refused) on Vercel. Never set it in Vercel.
   */
  LOCAL_PRODUCTION_CHECK: boolFlag('false'),
};

type SharedOutput = z.output<z.ZodObject<typeof sharedShape>>;

/** Cross-field rules shared by the web and worker schemas. */
function crossChecks(env: SharedOutput, ctx: z.RefinementCtx) {
  const fail = (path: string, message: string) =>
    ctx.addIssue({ code: 'custom', path: [path], message });

  // The dev-only test wallet can NEVER run in production (ACCOUNT_TYPES.md §4.1, SECURITY T16).
  if (
    env.DEV_TEST_WALLET_ENABLED &&
    (env.NODE_ENV === 'production' || env.CHAIN_ID === QIE_MAINNET_CHAIN_ID)
  ) {
    fail('DEV_TEST_WALLET_ENABLED', 'must be false when NODE_ENV=production or CHAIN_ID=1990');
  }
  // Tests migrate and truncate the test database, so it must never be the dev database.
  if (env.TEST_DATABASE_URL && dbIdentity(env.TEST_DATABASE_URL) === dbIdentity(env.DATABASE_URL)) {
    fail('TEST_DATABASE_URL', 'must point at a different database than DATABASE_URL');
  }
  if (env.EMAIL_TRANSPORT === 'resend' && (!env.RESEND_API_KEY || !env.EMAIL_FROM)) {
    fail('EMAIL_TRANSPORT', 'resend requires RESEND_API_KEY and EMAIL_FROM to be set');
  }
  if (env.EMAIL_TRANSPORT === 'smtp') {
    for (const name of [
      'SMTP_HOST',
      'SMTP_PORT',
      'SMTP_USER',
      'SMTP_PASSWORD',
      'EMAIL_FROM',
    ] as const) {
      if (env[name] === undefined) fail(name, 'is required when EMAIL_TRANSPORT is smtp');
    }
    // Gmail only sends mail whose From address is the account that logged in.
    if (
      env.SMTP_HOST &&
      /(^|\.)gmail\.com$/i.test(env.SMTP_HOST) &&
      env.SMTP_USER &&
      env.EMAIL_FROM
    ) {
      const address = /<([^>]+)>/.exec(env.EMAIL_FROM)?.[1] ?? env.EMAIL_FROM;
      if (address.trim().toLowerCase() !== env.SMTP_USER.trim().toLowerCase()) {
        fail('EMAIL_FROM', 'must use the same address as SMTP_USER when the server is Gmail');
      }
    }
  }
  // Console emails would print verification/reset tokens into production logs.
  if (
    env.EMAIL_TRANSPORT === 'console' &&
    env.NODE_ENV === 'production' &&
    env.CHAIN_ID === QIE_MAINNET_CHAIN_ID
  ) {
    fail('EMAIL_TRANSPORT', 'must be "resend" or "smtp" in production on QIE Mainnet');
  }
  if (Boolean(env.UPSTASH_REDIS_REST_URL) !== Boolean(env.UPSTASH_REDIS_REST_TOKEN)) {
    fail(
      'UPSTASH_REDIS_REST_URL',
      'UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN must be set together',
    );
  }
  productionChecks(env, fail);
}

const LOCAL_HOST = /^(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]|.*\.local)$/i;
const hostOf = (url: string): string => {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
};

/** A secret with fewer than this many different characters (or bytes) is a placeholder, not a random value. */
const MIN_DISTINCT_CHARS = 12;
const MIN_DISTINCT_BYTES = 8;

/**
 * Production must be configured for real, and fails at start with the NAME of anything that is not (CLAUDE.md rule 7: no
 * values are ever printed). It applies whenever NODE_ENV=production, which is what Vercel sets for production AND preview
 * deployments. The only way out is LOCAL_PRODUCTION_CHECK=true on a developer machine, and that is refused on Vercel.
 */
function productionChecks(env: SharedOutput, fail: (path: string, message: string) => void): void {
  if (env.NODE_ENV !== 'production') return;
  if (env.LOCAL_PRODUCTION_CHECK) {
    if (env.VERCEL) {
      fail(
        'LOCAL_PRODUCTION_CHECK',
        'must not be set on Vercel (it is for a local production build only)',
      );
    }
    return;
  }

  if (env.CHAIN_ID !== QIE_MAINNET_CHAIN_ID) {
    fail('CHAIN_ID', 'must be 1990 (QIE Mainnet) in production; the local chain 31337 is refused');
  }
  for (const [name, value] of [
    ['APP_URL', env.APP_URL],
    ['BETTER_AUTH_URL', env.BETTER_AUTH_URL],
  ] as const) {
    if (value === undefined) continue;
    if (!value.startsWith('https://')) fail(name, 'must be an https:// URL in production');
    if (LOCAL_HOST.test(hostOf(value)))
      fail(name, 'must be the public address, not localhost, in production');
  }
  if (LOCAL_HOST.test(hostOf(env.DATABASE_URL))) {
    fail('DATABASE_URL', 'must be the hosted production database, not a local one');
  }
  for (const url of env.QIE_RPC_URLS ?? []) {
    if (LOCAL_HOST.test(hostOf(url))) {
      fail('QIE_RPC_URLS', 'must be public QIE RPC endpoints, not a local node, in production');
      break;
    }
  }
  if (new Set(env.BETTER_AUTH_SECRET).size < MIN_DISTINCT_CHARS) {
    fail(
      'BETTER_AUTH_SECRET',
      'looks like a placeholder; generate a long random secret for production',
    );
  }
  if (new Set(Buffer.from(env.DATA_ENCRYPTION_KEY, 'base64')).size < MIN_DISTINCT_BYTES) {
    fail(
      'DATA_ENCRYPTION_KEY',
      'looks like a placeholder; generate 32 random bytes for production',
    );
  }
  if (!env.CRON_SECRET) {
    fail('CRON_SECRET', 'is required in production (it protects /api/internal/sync)');
  }
  if (env.EMAIL_TRANSPORT === 'console') {
    fail('EMAIL_TRANSPORT', 'must be "resend" or "smtp" in production');
  }
}

/** host + database name, so two URLs with different credentials or options still compare equal. */
export function dbIdentity(url: string): string {
  try {
    const u = new URL(url);
    return `${u.host.toLowerCase()}${u.pathname}`;
  } catch {
    return url;
  }
}

function withDefaults<T extends SharedOutput>(env: T) {
  return {
    ...env,
    BETTER_AUTH_URL: env.BETTER_AUTH_URL ?? env.APP_URL,
    QIE_RPC_URLS: env.QIE_RPC_URLS ?? defaultRpcUrls(env.CHAIN_ID),
  };
}

export const webServerEnvSchema = z
  .object(sharedShape)
  .superRefine(crossChecks)
  .transform(withDefaults);

export const workerEnvSchema = z
  .object({
    ...sharedShape,
    // Worker only (ADR-005). Holds ONLY QIE for network fees. Never read by the web app.
    GAS_DRIP_PRIVATE_KEY: z
      .string()
      .refine((v) => /^0x[0-9a-fA-F]{64}$/.test(v), 'must be a 0x-prefixed 32-byte hex key')
      .optional(),
  })
  .superRefine(crossChecks)
  .transform(withDefaults);

export const clientEnvSchema = z.object({
  NEXT_PUBLIC_APP_URL: z.url().default('http://localhost:3000'),
  NEXT_PUBLIC_CHAIN_ID: chainIdSchema,
});

export type WebServerEnv = z.output<typeof webServerEnvSchema>;
export type WorkerEnv = z.output<typeof workerEnvSchema>;
export type ClientEnv = z.output<typeof clientEnvSchema>;

export interface EnvIssue {
  name: string;
  message: string;
}

export class EnvValidationError extends Error {
  readonly issues: EnvIssue[];
  constructor(scope: string, issues: EnvIssue[]) {
    const lines = issues.map((i) => `  - ${i.name}: ${i.message}`);
    super(
      [
        `Invalid environment for ${scope}. Fix your .env (see .env.example):`,
        ...lines,
        '(Only variable names are shown; values are never printed.)',
      ].join('\n'),
    );
    this.name = 'EnvValidationError';
    this.issues = issues;
  }
}

/** Empty strings (`KEY=` lines copied from .env.example) count as "not set". */
function normalize(raw: RawEnv): RawEnv {
  return Object.fromEntries(Object.entries(raw).filter(([, v]) => v !== undefined && v !== ''));
}

function parseWith<T>(schema: z.ZodType<T>, scope: string, raw: RawEnv): T {
  const result = schema.safeParse(normalize(raw));
  if (result.success) return result.data;
  throw new EnvValidationError(
    scope,
    result.error.issues.map((i) => ({ name: String(i.path[0] ?? '(config)'), message: i.message })),
  );
}

export const parseWebServerEnv = (raw: RawEnv = process.env): WebServerEnv =>
  parseWith(webServerEnvSchema, 'the web server', raw);

export const parseWorkerEnv = (raw: RawEnv = process.env): WorkerEnv =>
  parseWith(workerEnvSchema, 'the worker', raw);

export const parseClientEnv = (raw: RawEnv): ClientEnv =>
  parseWith(clientEnvSchema, 'the browser bundle', raw);

/** Validates server and client variables together and checks they agree. */
export function parseWebEnv(raw: RawEnv = process.env): {
  server: WebServerEnv;
  client: ClientEnv;
} {
  const server = parseWebServerEnv(raw);
  const client = parseClientEnv({
    NEXT_PUBLIC_APP_URL: raw.NEXT_PUBLIC_APP_URL,
    NEXT_PUBLIC_CHAIN_ID: raw.NEXT_PUBLIC_CHAIN_ID,
  });
  if (client.NEXT_PUBLIC_CHAIN_ID !== server.CHAIN_ID) {
    throw new EnvValidationError('the web app', [
      { name: 'NEXT_PUBLIC_CHAIN_ID', message: 'must equal CHAIN_ID' },
    ]);
  }
  // In production the address the browser bundle was built with must be the address the server believes it has
  // (links in emails, the wallet sign-in domain and cookies all derive from them).
  if (
    server.NODE_ENV === 'production' &&
    !server.LOCAL_PRODUCTION_CHECK &&
    new URL(client.NEXT_PUBLIC_APP_URL).origin !== new URL(server.APP_URL).origin
  ) {
    throw new EnvValidationError('the web app', [
      { name: 'NEXT_PUBLIC_APP_URL', message: 'must equal APP_URL in production' },
    ]);
  }
  return { server, client };
}
