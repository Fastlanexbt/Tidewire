import { describe, expect, it } from 'vitest';
import { hostRedirects } from '@/lib/host-redirects';

/** www and old-host redirects: permanent, from APP_URL, and the sync endpoint is never redirected on the old host. */

const APP_URL = 'https://app.example.test';
const LEGACY = 'old-name.example.test';

/** The path part of a redirect's `source`, as a plain regular expression (the part inside `:path(...)`). */
function pathMatcher(source: string): RegExp {
  const inner = /^\/:path\((.*)\)$/.exec(source)?.[1];
  if (inner === undefined) throw new Error(`unexpected source ${source}`);
  return new RegExp(`^/${inner}$`);
}

describe('hostRedirects', () => {
  it('does nothing in local development or without an address', () => {
    expect(hostRedirects({})).toEqual([]);
    expect(
      hostRedirects({ APP_URL: 'http://localhost:3000', LEGACY_REDIRECT_HOST: LEGACY }),
    ).toEqual([]);
    expect(hostRedirects({ APP_URL: 'not a url', LEGACY_REDIRECT_HOST: LEGACY })).toEqual([]);
  });

  it('redirects www to the apex domain, permanently, keeping the path', () => {
    const [www] = hostRedirects({ APP_URL: 'https://example.test' });
    expect(www).toEqual({
      source: '/:path(.*)',
      has: [{ type: 'host', value: 'www.example.test' }],
      destination: 'https://example.test/:path',
      permanent: true,
    });
  });

  it('adds no www redirect when APP_URL is already a subdomain', () => {
    expect(hostRedirects({ APP_URL })).toEqual([]);
  });

  it('redirects the old host to APP_URL, permanently, from the environment (no hard-coded domain)', () => {
    const redirects = hostRedirects({ APP_URL, LEGACY_REDIRECT_HOST: ` ${LEGACY.toUpperCase()} ` });
    expect(redirects).toHaveLength(1);
    expect(redirects[0]).toMatchObject({
      has: [{ type: 'host', value: LEGACY }],
      destination: `${APP_URL}/:path`,
      permanent: true,
    });
  });

  it('never redirects the sync endpoint on the old host, but redirects everything else', () => {
    const match = pathMatcher(hostRedirects({ APP_URL, LEGACY_REDIRECT_HOST: LEGACY })[0]!.source);
    for (const kept of ['/api/internal/sync', '/api/internal/sync/'])
      expect(match.test(kept), kept).toBe(false);
    for (const moved of [
      '/',
      '/login',
      '/i/abc123',
      '/api/health',
      '/api/internal/syncing',
      '/api/internal',
      '/api/v1/me',
    ]) {
      expect(match.test(moved), moved).toBe(true);
    }
  });

  it('ignores an old host that is the same as the new one, or not a hostname', () => {
    expect(hostRedirects({ APP_URL, LEGACY_REDIRECT_HOST: 'app.example.test' })).toEqual([]);
    expect(hostRedirects({ APP_URL, LEGACY_REDIRECT_HOST: 'https://x.test/path' })).toEqual([]);
    expect(hostRedirects({ APP_URL, LEGACY_REDIRECT_HOST: '' })).toEqual([]);
  });

  it('can do both at once for an apex domain', () => {
    const redirects = hostRedirects({
      APP_URL: 'https://example.test',
      LEGACY_REDIRECT_HOST: LEGACY,
    });
    expect(redirects.map((r) => r.has[0]?.value)).toEqual(['www.example.test', LEGACY]);
  });
});
