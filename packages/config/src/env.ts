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
    .enum(['console', 'resend'], { error: 'must be "console" or "resend"' })
    .default('console'),
  RESEND_API_KEY: z.string().min(1).optional(),
  EMAIL_FROM: z.string().min(3).optional(),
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
  // Console emails would print verification/reset tokens into production logs.
  if (
    env.EMAIL_TRANSPORT === 'console' &&
    env.NODE_ENV === 'production' &&
    env.CHAIN_ID === QIE_MAINNET_CHAIN_ID
  ) {
    fail('EMAIL_TRANSPORT', 'must be "resend" in production on QIE Mainnet');
  }
  if (Boolean(env.UPSTASH_REDIS_REST_URL) !== Boolean(env.UPSTASH_REDIS_REST_TOKEN)) {
    fail(
      'UPSTASH_REDIS_REST_URL',
      'UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN must be set together',
    );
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
  return { server, client };
}
