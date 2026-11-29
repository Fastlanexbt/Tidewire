import { describe, expect, it } from 'vitest';
import { z, ZodError } from 'zod';
import { ConflictError, ForbiddenError, RateLimitedError, ValidationError } from '../errors';
import { InvalidTransitionError } from '../errors';
import { FakeClock } from '../testing';
import { BadRequestError, toProblem } from './problem';
import { MemoryRateLimiter } from './rate-limit';
import { clientIp, isAllowedOrigin, newRequestId } from './request';

describe('toProblem (RFC 9457)', () => {
  it('maps a domain error to its code and status, with the request id', () => {
    const p = toProblem(
      new ConflictError('That handle is taken'),
      'req_1',
      'https://app.example.test',
    );
    expect(p.status).toBe(409);
    expect(p.headers['content-type']).toBe('application/problem+json');
    expect(p.body).toEqual({
      type: 'https://app.example.test/errors/conflict',
      title: 'Conflict',
      status: 409,
      code: 'conflict',
      detail: 'That handle is taken',
      requestId: 'req_1',
      error: { code: 'conflict', message: 'That handle is taken', ref: '1' },
    });
  });

  it('the error type URL comes from APP_URL (no hard-coded domain): any host, a trailing slash, or none at all', () => {
    const type = (appUrl?: string) => toProblem(new ConflictError('x'), 'r', appUrl).body.type;
    expect(type('http://localhost:3000')).toBe('http://localhost:3000/errors/conflict');
    expect(type('https://pay.some-other-domain.test/')).toBe(
      'https://pay.some-other-domain.test/errors/conflict',
    );
    // No APP_URL: RFC 9457's default type, and the `code` field still identifies the error.
    expect(type(undefined)).toBe('about:blank');
    expect(type('')).toBe('about:blank');
    expect(toProblem(new ConflictError('x'), 'r').body.code).toBe('conflict');
  });

  it.each([
    [new ForbiddenError('nope'), 403, 'forbidden'],
    [new ValidationError('bad'), 422, 'validation_failed'],
    [new InvalidTransitionError('x'), 409, 'invalid_transition'],
    [new BadRequestError('Send JSON'), 422, 'validation_failed'],
  ])('maps %s', (error, status, code) => {
    const p = toProblem(error, 'r');
    expect([p.status, p.body.code]).toEqual([status, code]);
  });

  it('maps a zod error to 422 with one entry per issue and a dotted path', () => {
    const schema = z.object({ a: z.string(), nested: z.object({ n: z.number() }) });
    const result = schema.safeParse({ a: 1, nested: { n: 'x' } });
    expect(result.success).toBe(false);
    const p = toProblem(result.error as ZodError, 'r');
    expect(p.status).toBe(422);
    expect(p.body.code).toBe('validation_failed');
    expect(p.body.errors?.map((e) => e.path).sort()).toEqual(['a', 'nested.n']);
  });

  it('rate limited carries Retry-After', () => {
    const p = toProblem(new RateLimitedError(17), 'r');
    expect(p.status).toBe(429);
    expect(p.headers['retry-after']).toBe('17');
  });

  it('an unknown error becomes a generic 500 that leaks nothing', () => {
    const secretish = new Error(
      'connection to postgres://user:pw@host failed: select * from "User"',
    );
    const p = toProblem(secretish, 'req_9');
    expect(p.status).toBe(500);
    expect(p.body.code).toBe('internal');
    expect(JSON.stringify(p.body)).not.toMatch(/postgres|select|user:pw/i);
    expect(p.body.requestId).toBe('req_9');
  });
});

describe('MemoryRateLimiter', () => {
  const rule = { limit: 3, windowSeconds: 60 };

  it('allows up to the limit, then blocks with a Retry-After, then resets with the window', async () => {
    const clock = new FakeClock();
    const rl = new MemoryRateLimiter(clock);
    const results = [];
    for (let i = 0; i < 5; i++) results.push(await rl.check('ip:1', rule));
    expect(results.map((r) => r.allowed)).toEqual([true, true, true, false, false]);
    expect(results[3]?.retryAfterSeconds).toBe(60);
    clock.advance(30_000);
    expect((await rl.check('ip:1', rule)).retryAfterSeconds).toBe(30);
    clock.advance(31_000);
    expect((await rl.check('ip:1', rule)).allowed).toBe(true);
  });

  it('counts each key separately', async () => {
    const rl = new MemoryRateLimiter(new FakeClock());
    for (let i = 0; i < 4; i++) await rl.check('a', rule);
    expect((await rl.check('a', rule)).allowed).toBe(false);
    expect((await rl.check('b', rule)).allowed).toBe(true);
  });
});

describe('request helpers', () => {
  it('request ids look like req_ plus 18 hex characters and are unique', () => {
    const ids = new Set(Array.from({ length: 50 }, newRequestId));
    expect(ids.size).toBe(50);
    for (const id of ids) expect(id).toMatch(/^req_[0-9a-f]{18}$/);
  });

  it('the client IP is the FIRST forwarded hop, then x-real-ip, else "unknown"', () => {
    expect(clientIp(new Headers({ 'x-forwarded-for': '1.2.3.4, 10.0.0.1' }))).toBe('1.2.3.4');
    expect(clientIp(new Headers({ 'x-real-ip': '5.6.7.8' }))).toBe('5.6.7.8');
    expect(clientIp(new Headers())).toBe('unknown');
  });

  describe('CSRF origin check', () => {
    const app = 'https://app.example.test';
    it('always allows safe methods', () => {
      expect(isAllowedOrigin('GET', new Headers({ origin: 'https://evil.test' }), app)).toBe(true);
    });
    it('a mutation must come from this origin', () => {
      expect(isAllowedOrigin('POST', new Headers({ origin: app }), app)).toBe(true);
      expect(isAllowedOrigin('POST', new Headers({ origin: 'https://evil.test' }), app)).toBe(
        false,
      );
      expect(
        isAllowedOrigin('POST', new Headers({ origin: 'https://app.example.test.evil.test' }), app),
      ).toBe(false);
      expect(isAllowedOrigin('DELETE', new Headers({ origin: 'null' }), app)).toBe(false);
    });
    it('without Origin it falls back to Sec-Fetch-Site, and allows non-browser clients', () => {
      expect(isAllowedOrigin('POST', new Headers({ 'sec-fetch-site': 'cross-site' }), app)).toBe(
        false,
      );
      expect(isAllowedOrigin('POST', new Headers({ 'sec-fetch-site': 'same-site' }), app)).toBe(
        false,
      );
      expect(isAllowedOrigin('POST', new Headers({ 'sec-fetch-site': 'same-origin' }), app)).toBe(
        true,
      );
      expect(isAllowedOrigin('POST', new Headers(), app)).toBe(true);
    });
  });
});
