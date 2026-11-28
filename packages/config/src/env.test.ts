import { describe, expect, it } from 'vitest';
import {
  clientEnvSchema,
  EnvValidationError,
  parseClientEnv,
  parseWebEnv,
  parseWebServerEnv,
  parseWorkerEnv,
  webServerEnvSchema,
} from './index';
import { fakeDevEnv } from './testing';

function failureOf(fn: () => unknown): EnvValidationError {
  try {
    fn();
  } catch (e) {
    if (e instanceof EnvValidationError) return e;
    throw e;
  }
  throw new Error('expected an EnvValidationError but nothing was thrown');
}

describe('web server env', () => {
  it('accepts a minimal valid dev environment and applies defaults', () => {
    const env = parseWebServerEnv(fakeDevEnv());
    expect(env.CHAIN_ID).toBe(31337);
    expect(env.CONFIRMATIONS).toBe(3);
    expect(env.INDEXER_POLL_MS).toBe(3000);
    expect(env.INDEXER_MAX_RANGE).toBe(2000);
    expect(env.EMAIL_TRANSPORT).toBe('console');
    expect(env.DEV_TEST_WALLET_ENABLED).toBe(false);
    expect(env.MAINTENANCE_MODE).toBe(false);
    expect(env.BETTER_AUTH_URL).toBe(env.APP_URL);
    expect(env.QIE_RPC_URLS).toEqual(['http://127.0.0.1:8545']);
  });

  it('reports every missing required variable by name, in one error', () => {
    const err = failureOf(() => parseWebServerEnv({}));
    const names = err.issues.map((i) => i.name);
    expect(names).toEqual(
      expect.arrayContaining(['DATABASE_URL', 'BETTER_AUTH_SECRET', 'DATA_ENCRYPTION_KEY']),
    );
    expect(err.message).toContain('DATABASE_URL: is required but missing');
    expect(err.message).toContain('.env.example');
  });

  it('treats empty strings (KEY= lines from .env.example) as not set', () => {
    const err = failureOf(() => parseWebServerEnv(fakeDevEnv({ DATABASE_URL: '' })));
    expect(err.issues.map((i) => i.name)).toContain('DATABASE_URL');
    const ok = parseWebServerEnv(fakeDevEnv({ QIE_RPC_URLS: '', RESEND_API_KEY: '' }));
    expect(ok.QIE_RPC_URLS).toEqual(['http://127.0.0.1:8545']);
  });

  it('never puts variable VALUES in the error message', () => {
    const secret = 'super-secret-value-that-is-too-short';
    const err = failureOf(() =>
      parseWebServerEnv(
        fakeDevEnv({
          BETTER_AUTH_SECRET: 'short',
          DATABASE_URL: `not-a-url-${secret}`,
          CONFIRMATIONS: `abc-${secret}`,
        }),
      ),
    );
    expect(err.message).not.toContain(secret);
    expect(err.message).not.toContain('short');
    expect(err.issues.map((i) => i.name)).toEqual(
      expect.arrayContaining(['BETTER_AUTH_SECRET', 'DATABASE_URL', 'CONFIRMATIONS']),
    );
  });

  it('rejects a DATA_ENCRYPTION_KEY that is not 32 bytes of base64', () => {
    const err = failureOf(() =>
      parseWebServerEnv(
        fakeDevEnv({ DATA_ENCRYPTION_KEY: Buffer.alloc(16, 1).toString('base64') }),
      ),
    );
    expect(err.issues.map((i) => i.name)).toContain('DATA_ENCRYPTION_KEY');
  });

  it('caps INDEXER_MAX_RANGE at the measured QIE getLogs limit of 10,000 blocks', () => {
    expect(parseWebServerEnv(fakeDevEnv({ INDEXER_MAX_RANGE: '10000' })).INDEXER_MAX_RANGE).toBe(
      10000,
    );
    const err = failureOf(() => parseWebServerEnv(fakeDevEnv({ INDEXER_MAX_RANGE: '10001' })));
    expect(err.issues.map((i) => i.name)).toContain('INDEXER_MAX_RANGE');
  });

  it('only allows chains 31337 and 1990 (no testnet)', () => {
    expect(parseWebServerEnv(fakeDevEnv({ CHAIN_ID: '1990' })).CHAIN_ID).toBe(1990);
    const err = failureOf(() => parseWebServerEnv(fakeDevEnv({ CHAIN_ID: '1983' })));
    expect(err.issues.map((i) => i.name)).toContain('CHAIN_ID');
  });

  it('defaults mainnet RPCs in the measured order rpc5, rpc1, rpc2, rpc3, rpc4', () => {
    const env = parseWebServerEnv(fakeDevEnv({ CHAIN_ID: '1990' }));
    expect(env.QIE_RPC_URLS).toEqual([
      'https://rpc5mainnet.qie.digital/',
      'https://rpc1mainnet.qie.digital/',
      'https://rpc2mainnet.qie.digital/',
      'https://rpc3mainnet.qie.digital/',
      'https://rpc4mainnet.qie.digital/',
    ]);
  });

  it('parses a custom comma-separated RPC list and rejects non-http entries', () => {
    const env = parseWebServerEnv(
      fakeDevEnv({ QIE_RPC_URLS: 'https://a.example, https://b.example' }),
    );
    expect(env.QIE_RPC_URLS).toEqual(['https://a.example', 'https://b.example']);
    const err = failureOf(() => parseWebServerEnv(fakeDevEnv({ QIE_RPC_URLS: 'ftp://a.example' })));
    expect(err.issues.map((i) => i.name)).toContain('QIE_RPC_URLS');
  });

  it('refuses the dev-only test wallet in production or on chain 1990', () => {
    expect(
      parseWebServerEnv(fakeDevEnv({ DEV_TEST_WALLET_ENABLED: 'true' })).DEV_TEST_WALLET_ENABLED,
    ).toBe(true);
    for (const extra of [{ NODE_ENV: 'production' }, { CHAIN_ID: '1990' }]) {
      const err = failureOf(() =>
        parseWebServerEnv(
          fakeDevEnv({
            DEV_TEST_WALLET_ENABLED: 'true',
            EMAIL_TRANSPORT: 'resend',
            RESEND_API_KEY: 'k',
            EMAIL_FROM: 'a@b.test',
            ...extra,
          }),
        ),
      );
      expect(err.issues.map((i) => i.name)).toContain('DEV_TEST_WALLET_ENABLED');
    }
  });

  it('refuses a TEST_DATABASE_URL that points at the same database as DATABASE_URL', () => {
    const same = 'postgresql://user:pass@db.example.test/tidewire_dev';
    const err = failureOf(() =>
      parseWebServerEnv(
        fakeDevEnv({ DATABASE_URL: same, TEST_DATABASE_URL: `${same}?sslmode=require` }),
      ),
    );
    expect(err.issues.map((i) => i.name)).toContain('TEST_DATABASE_URL');
  });

  it('requires the resend settings when the transport is resend, and forbids console on production mainnet', () => {
    const missing = failureOf(() => parseWebServerEnv(fakeDevEnv({ EMAIL_TRANSPORT: 'resend' })));
    expect(missing.issues.map((i) => i.name)).toContain('EMAIL_TRANSPORT');
    const prodConsole = failureOf(() =>
      parseWebServerEnv(fakeDevEnv({ NODE_ENV: 'production', CHAIN_ID: '1990' })),
    );
    expect(prodConsole.issues.map((i) => i.name)).toContain('EMAIL_TRANSPORT');
  });

  it('requires the two Upstash variables together', () => {
    const err = failureOf(() =>
      parseWebServerEnv(fakeDevEnv({ UPSTASH_REDIS_REST_URL: 'https://x.example' })),
    );
    expect(err.issues.map((i) => i.name)).toContain('UPSTASH_REDIS_REST_URL');
  });
});

describe('worker env', () => {
  const key = `0x${'ab'.repeat(32)}`;

  it('accepts the optional worker-only gas-drip key', () => {
    expect(parseWorkerEnv(fakeDevEnv({ GAS_DRIP_PRIVATE_KEY: key })).GAS_DRIP_PRIVATE_KEY).toBe(
      key,
    );
    expect(parseWorkerEnv(fakeDevEnv()).GAS_DRIP_PRIVATE_KEY).toBeUndefined();
  });

  it('rejects a malformed gas-drip key without echoing it', () => {
    const err = failureOf(() =>
      parseWorkerEnv(fakeDevEnv({ GAS_DRIP_PRIVATE_KEY: 'not-a-key-123' })),
    );
    expect(err.issues.map((i) => i.name)).toContain('GAS_DRIP_PRIVATE_KEY');
    expect(err.message).not.toContain('not-a-key-123');
  });

  it('keeps the gas-drip key out of the web schema (ADR-005)', () => {
    expect(Object.keys(webServerEnvSchema.def.in.shape)).not.toContain('GAS_DRIP_PRIVATE_KEY');
    // Even if it is present in the process environment, the web parse neither exposes nor needs it.
    const web = parseWebServerEnv(fakeDevEnv({ GAS_DRIP_PRIVATE_KEY: key })) as Record<
      string,
      unknown
    >;
    expect(web.GAS_DRIP_PRIVATE_KEY).toBeUndefined();
  });
});

describe('client env', () => {
  it('only exposes NEXT_PUBLIC_* names, none of which look like secrets', () => {
    const names = Object.keys(clientEnvSchema.shape);
    expect(names.length).toBeGreaterThan(0);
    for (const name of names) {
      expect(name.startsWith('NEXT_PUBLIC_')).toBe(true);
      expect(name).not.toMatch(/SECRET|PRIVATE|TOKEN|PASSWORD|KEY/);
    }
  });

  it('applies defaults and rejects an unsupported chain', () => {
    expect(parseClientEnv({})).toEqual({
      NEXT_PUBLIC_APP_URL: 'http://localhost:3000',
      NEXT_PUBLIC_CHAIN_ID: 31337,
    });
    expect(() => parseClientEnv({ NEXT_PUBLIC_CHAIN_ID: '1983' })).toThrow(EnvValidationError);
  });

  it('requires NEXT_PUBLIC_CHAIN_ID to equal CHAIN_ID', () => {
    expect(
      parseWebEnv(fakeDevEnv({ CHAIN_ID: '31337', NEXT_PUBLIC_CHAIN_ID: '31337' })).client
        .NEXT_PUBLIC_CHAIN_ID,
    ).toBe(31337);
    const err = failureOf(() =>
      parseWebEnv(fakeDevEnv({ CHAIN_ID: '31337', NEXT_PUBLIC_CHAIN_ID: '1990' })),
    );
    expect(err.issues.map((i) => i.name)).toContain('NEXT_PUBLIC_CHAIN_ID');
  });
});

describe('production configuration (fails at start, naming the variable, never printing a value)', () => {
  const good = {
    NODE_ENV: 'production',
    CHAIN_ID: '1990',
    APP_URL: 'https://app.example.test',
    DATABASE_URL: 'postgresql://user:pass@db.prod.example.test/tidewire_prod',
    BETTER_AUTH_SECRET: 'Kq8vZ2mXr4TnB7yLc1WdPf6HsJ9aEu3G0oIiVx5N',
    DATA_ENCRYPTION_KEY: Buffer.from(
      Array.from({ length: 32 }, (_, i) => (i * 37 + 11) % 256),
    ).toString('base64'),
    EMAIL_TRANSPORT: 'resend',
    RESEND_API_KEY: 'k',
    EMAIL_FROM: 'Tidewire <no-reply@app.example.test>',
    CRON_SECRET: 'cron-secret-'.padEnd(48, 'x7Q'),
  };
  const names = (overrides: Record<string, string | undefined>) =>
    failureOf(() => parseWebServerEnv(fakeDevEnv({ ...good, ...overrides }))).issues.map(
      (i) => i.name,
    );

  it('accepts a complete production environment', () => {
    expect(parseWebServerEnv(fakeDevEnv(good)).CHAIN_ID).toBe(1990);
  });

  it('refuses the local chain, a localhost or http address, and a local database or RPC', () => {
    expect(names({ CHAIN_ID: '31337' })).toContain('CHAIN_ID');
    expect(names({ APP_URL: 'http://localhost:3000' })).toEqual(
      expect.arrayContaining(['APP_URL']),
    );
    expect(names({ APP_URL: 'http://app.example.test' })).toContain('APP_URL');
    expect(names({ BETTER_AUTH_URL: 'https://localhost:3000' })).toContain('BETTER_AUTH_URL');
    expect(names({ DATABASE_URL: 'postgresql://u:p@localhost/db' })).toContain('DATABASE_URL');
    expect(names({ QIE_RPC_URLS: 'http://127.0.0.1:8545' })).toContain('QIE_RPC_URLS');
  });

  it('refuses a placeholder auth secret or encryption key, and a missing or short CRON_SECRET', () => {
    expect(names({ BETTER_AUTH_SECRET: 'a'.repeat(40) })).toContain('BETTER_AUTH_SECRET');
    expect(names({ BETTER_AUTH_SECRET: 'password1234password1234password1234' })).toContain(
      'BETTER_AUTH_SECRET',
    );
    expect(names({ DATA_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString('base64') })).toContain(
      'DATA_ENCRYPTION_KEY',
    );
    expect(names({ CRON_SECRET: undefined })).toContain('CRON_SECRET');
    expect(names({ CRON_SECRET: 'short' })).toContain('CRON_SECRET');
  });

  it('requires real email in production', () => {
    expect(names({ EMAIL_TRANSPORT: 'console' })).toContain('EMAIL_TRANSPORT');
  });

  it('error text names variables only, never a value', () => {
    const err = failureOf(() =>
      parseWebServerEnv(fakeDevEnv({ ...good, BETTER_AUTH_SECRET: 'a'.repeat(40) })),
    );
    expect(err.message).not.toContain('a'.repeat(40));
    expect(err.message).not.toContain(good.DATABASE_URL);
  });

  it('LOCAL_PRODUCTION_CHECK lets a developer machine run a production build, but never on Vercel', () => {
    const local = { NODE_ENV: 'production', LOCAL_PRODUCTION_CHECK: 'true' };
    expect(() => parseWebServerEnv(fakeDevEnv(local))).not.toThrow();
    expect(
      failureOf(() => parseWebServerEnv(fakeDevEnv({ ...local, VERCEL: '1' }))).issues.map(
        (i) => i.name,
      ),
    ).toContain('LOCAL_PRODUCTION_CHECK');
  });

  it('outside production none of this applies (development and tests are unchanged)', () => {
    expect(() => parseWebServerEnv(fakeDevEnv())).not.toThrow();
    expect(() => parseWebServerEnv(fakeDevEnv({ NODE_ENV: 'development' }))).not.toThrow();
  });

  it('the browser bundle must have been built for the same address as the server', () => {
    const raw = {
      ...fakeDevEnv(good),
      NEXT_PUBLIC_CHAIN_ID: '1990',
      NEXT_PUBLIC_APP_URL: 'https://other.example.test',
    };
    expect(failureOf(() => parseWebEnv(raw)).issues.map((i) => i.name)).toContain(
      'NEXT_PUBLIC_APP_URL',
    );
    expect(() => parseWebEnv({ ...raw, NEXT_PUBLIC_APP_URL: good.APP_URL })).not.toThrow();
  });
});

describe('smtp email configuration (for example Gmail)', () => {
  const smtp = {
    EMAIL_TRANSPORT: 'smtp',
    SMTP_HOST: 'smtp.gmail.com',
    SMTP_PORT: '465',
    SMTP_USER: 'sender@gmail.com',
    SMTP_PASSWORD: 'abcd efgh ijkl mnop',
    EMAIL_FROM: 'Tidewire <sender@gmail.com>',
  };
  const names = (overrides: Record<string, string | undefined>) =>
    failureOf(() => parseWebServerEnv(fakeDevEnv({ ...smtp, ...overrides }))).issues.map(
      (i) => i.name,
    );

  it('accepts a complete smtp setup and reads the port as a number', () => {
    const env = parseWebServerEnv(fakeDevEnv(smtp));
    expect(env.EMAIL_TRANSPORT).toBe('smtp');
    expect(env.SMTP_PORT).toBe(465);
  });

  it('names every missing variable', () => {
    for (const name of ['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASSWORD', 'EMAIL_FROM']) {
      expect(names({ [name]: undefined }), name).toContain(name);
    }
  });

  it('rejects a port that is not a port', () => {
    expect(names({ SMTP_PORT: '70000' })).toContain('SMTP_PORT');
    expect(names({ SMTP_PORT: 'abc' })).toContain('SMTP_PORT');
  });

  it('Gmail only sends from the account that logged in, so EMAIL_FROM must match SMTP_USER', () => {
    expect(names({ EMAIL_FROM: 'Tidewire <someone-else@gmail.com>' })).toContain('EMAIL_FROM');
    expect(() =>
      parseWebServerEnv(fakeDevEnv({ ...smtp, EMAIL_FROM: 'sender@gmail.com' })),
    ).not.toThrow();
    // Another server is not held to that rule.
    expect(() =>
      parseWebServerEnv(
        fakeDevEnv({
          ...smtp,
          SMTP_HOST: 'smtp.example.test',
          EMAIL_FROM: 'Tidewire <other@example.test>',
        }),
      ),
    ).not.toThrow();
  });

  it('production accepts smtp instead of resend, still refuses console, and never prints the password', () => {
    const production = {
      ...smtp,
      NODE_ENV: 'production',
      CHAIN_ID: '1990',
      APP_URL: 'https://app.example.test',
      DATABASE_URL: 'postgresql://user:pass@db.prod.example.test/tidewire_prod',
      BETTER_AUTH_SECRET: 'Kq8vZ2mXr4TnB7yLc1WdPf6HsJ9aEu3G0oIiVx5N',
      DATA_ENCRYPTION_KEY: Buffer.from(
        Array.from({ length: 32 }, (_, i) => (i * 37 + 11) % 256),
      ).toString('base64'),
      CRON_SECRET: 'cron-secret-'.padEnd(48, 'x7Q'),
    };
    expect(() => parseWebServerEnv(fakeDevEnv(production))).not.toThrow();
    const err = failureOf(() =>
      parseWebServerEnv(fakeDevEnv({ ...production, EMAIL_TRANSPORT: 'console' })),
    );
    expect(err.issues.map((i) => i.name)).toContain('EMAIL_TRANSPORT');
    const bad = failureOf(() => parseWebServerEnv(fakeDevEnv({ ...production, SMTP_PORT: 'abc' })));
    expect(bad.message).not.toContain(smtp.SMTP_PASSWORD);
  });
});
