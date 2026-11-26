import { afterEach, describe, expect, it } from 'vitest';
import { getPrisma, withPoolSettings } from './system';

describe('withPoolSettings (Neon connection settings)', () => {
  const base = 'postgresql://user:pw@host.example.test/db';

  it('adds a small pool, a long pool wait and a 30 s connect timeout (so a sleeping Neon compute can wake)', () => {
    const u = new URL(withPoolSettings(base));
    expect(u.searchParams.get('connection_limit')).toBe('5');
    expect(u.searchParams.get('pool_timeout')).toBe('30');
    expect(u.searchParams.get('connect_timeout')).toBe('30');
  });

  it('never overrides what the URL already sets, and keeps credentials and other options intact', () => {
    const u = new URL(
      withPoolSettings(`${base}?sslmode=require&connect_timeout=10&connection_limit=2`),
    );
    expect(u.searchParams.get('connect_timeout')).toBe('10');
    expect(u.searchParams.get('connection_limit')).toBe('2');
    expect(u.searchParams.get('sslmode')).toBe('require');
    expect(u.username).toBe('user');
    expect(u.password).toBe('pw');
  });

  it('takes the pool size as a parameter', () => {
    expect(new URL(withPoolSettings(base, 9)).searchParams.get('connection_limit')).toBe('9');
  });
});

describe('getPrisma', () => {
  const saved = process.env.DATABASE_URL;
  afterEach(() => {
    if (saved === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = saved;
  });

  it('refuses to build a client without DATABASE_URL (and does not connect on import)', () => {
    delete process.env.DATABASE_URL;
    expect(() => getPrisma()).toThrow('DATABASE_URL is not set');
  });
});
