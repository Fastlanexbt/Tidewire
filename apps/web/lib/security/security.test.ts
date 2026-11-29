import { describe, expect, it } from 'vitest';
import { buildCsp, newNonce, securityHeaders } from './headers';
import { gate, safeNext } from './route-gate';

const base = { nonce: 'abc123==', isDev: false, isProd: true, chainId: 1990 };

describe('Content-Security-Policy', () => {
  const csp = buildCsp(base);
  const dir = (name: string) => csp.split('; ').find((d) => d.startsWith(`${name} `)) ?? '';

  it("locks scripts to self plus this request's nonce, with no unsafe-inline and no eval in production", () => {
    expect(dir('script-src')).toBe("script-src 'self' 'nonce-abc123==' 'strict-dynamic'");
    expect(csp).not.toMatch(/script-src[^;]*unsafe-(inline|eval)/);
  });

  it('forbids framing, plugins, foreign form targets and a changed base URI', () => {
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("form-action 'self'");
    expect(csp).toContain("base-uri 'self'");
    expect(csp).toContain('upgrade-insecure-requests');
  });

  it('connect-src is self and QIE only in production; the local RPC appears only locally', () => {
    expect(dir('connect-src')).toBe("connect-src 'self' https://*.qie.digital");
    const local = buildCsp({ ...base, isDev: true, isProd: false, chainId: 31337 });
    expect(local).toContain('http://127.0.0.1:8545');
    expect(local).toContain("'unsafe-eval'"); // React refresh in `next dev` only
    expect(local).not.toContain('upgrade-insecure-requests');
  });

  it('a fresh nonce per call, 16 random bytes in base64', () => {
    const nonces = new Set(Array.from({ length: 30 }, newNonce));
    expect(nonces.size).toBe(30);
    for (const n of nonces) expect(n).toMatch(/^[A-Za-z0-9+/]{22}==$/);
  });
});

describe('securityHeaders', () => {
  it('sets the full set in production, including HSTS', () => {
    const h = securityHeaders(base);
    expect(h['X-Content-Type-Options']).toBe('nosniff');
    expect(h['X-Frame-Options']).toBe('DENY');
    expect(h['Referrer-Policy']).toBe('strict-origin-when-cross-origin');
    expect(h['Permissions-Policy']).toMatch(/camera=\(\)/);
    expect(h['Strict-Transport-Security']).toBe('max-age=31536000; includeSubDomains');
    expect(h['Content-Security-Policy']).toBe(buildCsp(base));
  });

  it('omits HSTS outside production (it would pin localhost to https)', () => {
    expect(
      securityHeaders({ ...base, isProd: false, isDev: true })['Strict-Transport-Security'],
    ).toBeUndefined();
  });
});

describe('route gate', () => {
  it.each([
    '/app',
    '/app/invoices',
    '/app/history',
    '/home',
    '/send',
    '/receive',
    '/swap',
    '/onboarding',
    '/continue',
  ])('%s needs a session', (pathname) => {
    expect(gate({ pathname, hasSessionCookie: false })).toEqual({
      action: 'redirect',
      location: `/login?next=${encodeURIComponent(pathname)}`,
    });
    expect(gate({ pathname, hasSessionCookie: true })).toEqual({ action: 'next' });
  });

  it('does not match look-alike paths', () => {
    for (const pathname of [
      '/application',
      '/homepage',
      '/apps',
      '/',
      '/pricing',
      '/api/v1/me',
      '/login',
    ]) {
      expect(gate({ pathname, hasSessionCookie: false }), pathname).toEqual({ action: 'next' });
    }
  });

  it('a session known to be UNVERIFIED goes to /verify-email; an unknown status is let through for the server to decide', () => {
    expect(gate({ pathname: '/app', hasSessionCookie: true, cachedEmailVerified: false })).toEqual({
      action: 'redirect',
      location: '/verify-email',
    });
    expect(
      gate({ pathname: '/app', hasSessionCookie: true, cachedEmailVerified: undefined }),
    ).toEqual({ action: 'next' });
    expect(gate({ pathname: '/app', hasSessionCookie: true, cachedEmailVerified: true })).toEqual({
      action: 'next',
    });
  });

  it('the verify-email page itself is reachable while unverified (no redirect loop)', () => {
    expect(
      gate({ pathname: '/verify-email', hasSessionCookie: true, cachedEmailVerified: false }),
    ).toEqual({ action: 'next' });
  });

  it('a signed-in verified user is sent away from login and register', () => {
    for (const pathname of ['/login', '/register', '/forgot-password']) {
      expect(gate({ pathname, hasSessionCookie: true, cachedEmailVerified: true })).toEqual({
        action: 'redirect',
        location: '/continue',
      });
      expect(gate({ pathname, hasSessionCookie: true, cachedEmailVerified: false })).toEqual({
        action: 'next',
      });
    }
  });

  it('safeNext allows only same-site relative paths (no open redirect)', () => {
    expect(safeNext('/app/invoices?x=1')).toBe('/app/invoices?x=1');
    for (const bad of [
      'https://evil.test',
      '//evil.test',
      '/\\evil.test',
      'javascript:alert(1)',
      '/\t/evil.test', // a browser drops the tab, leaving //evil.test
      '/\n/evil.test',
      '/\r/evil.test',
      '',
      null,
      undefined,
    ]) {
      expect(safeNext(bad as string | null | undefined), String(bad)).toBeNull();
    }
  });

  it('a signed-in verified user sent off /login keeps a safe ?next= for /continue to use', () => {
    const signedIn = { pathname: '/login', hasSessionCookie: true, cachedEmailVerified: true };
    expect(gate({ ...signedIn, next: '/app/history' })).toEqual({
      action: 'redirect',
      location: '/continue?next=%2Fapp%2Fhistory',
    });
    for (const next of ['//evil.test', 'https://evil.test', null, undefined]) {
      expect(gate({ ...signedIn, next })).toEqual({ action: 'redirect', location: '/continue' });
    }
  });
});
