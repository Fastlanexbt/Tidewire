import { fakeDevEnv } from '@tidewire/config/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const ORIGINAL = { ...process.env };

beforeEach(() => {
  vi.resetModules();
  for (const key of Object.keys(process.env)) delete process.env[key];
});

afterEach(() => {
  for (const key of Object.keys(process.env)) delete process.env[key];
  Object.assign(process.env, ORIGINAL);
});

describe('webEnv', () => {
  it('returns the validated environment with defaults', async () => {
    Object.assign(process.env, fakeDevEnv());
    const { webEnv } = await import('./env');
    const env = webEnv();
    expect(env.server.CHAIN_ID).toBe(31337);
    expect(env.client.NEXT_PUBLIC_CHAIN_ID).toBe(31337);
    expect(webEnv()).toBe(env); // parsed once
  });

  it('throws an error that names the missing variables and no values', async () => {
    const { webEnv } = await import('./env');
    expect(() => webEnv()).toThrow(/DATABASE_URL: is required but missing/);
  });
});
