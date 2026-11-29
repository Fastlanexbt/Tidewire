/**
 * Host redirects for next.config.ts. Dependency-free on purpose: the config file imports it before the app's path aliases exist.
 *
 * Two permanent (308) redirects, both to the deployment's own address (`APP_URL`, never a hard-coded domain):
 *  - `www.<apex>` to `<apex>`, when APP_URL is an apex domain;
 *  - an OLD host (`LEGACY_REDIRECT_HOST`, for example the vercel.app address the site lived at before it had a domain) to
 *    APP_URL, so old links keep working.
 * Path and query string are kept (Next appends the query to a redirect's destination). `/api/internal/sync` is NEVER redirected
 * on the old host: the GitHub pinger may still be calling the old address, and a redirect would break its POST/Bearer call.
 */

export interface HostRedirect {
  source: string;
  has: { type: 'host'; value: string }[];
  destination: string;
  permanent: true;
}

const SYNC_PATH = 'api/internal/sync';

/** Redirect every path except the sync endpoint (and nothing under it). */
const ALL_BUT_SYNC = `/:path((?!${SYNC_PATH}(?:/|$)).*)`;

function parseOrigin(value: string | undefined): URL | null {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  try {
    const url = new URL(trimmed);
    return url.protocol === 'https:' ? url : null;
  } catch {
    return null;
  }
}

export function hostRedirects(env: {
  APP_URL?: string | undefined;
  LEGACY_REDIRECT_HOST?: string | undefined;
}): HostRedirect[] {
  const app = parseOrigin(env.APP_URL);
  if (!app) return []; // local development (http) and anything unset: no host redirects
  const target = app.origin;
  const redirects: HostRedirect[] = [];

  const isApex = app.hostname.split('.').length === 2;
  if (isApex) {
    redirects.push({
      source: '/:path(.*)',
      has: [{ type: 'host', value: `www.${app.hostname}` }],
      destination: `${target}/:path`,
      permanent: true,
    });
  }

  const legacy = env.LEGACY_REDIRECT_HOST?.trim().toLowerCase();
  if (legacy && legacy !== app.hostname && /^[a-z0-9.-]+$/.test(legacy)) {
    redirects.push({
      source: ALL_BUT_SYNC,
      has: [{ type: 'host', value: legacy }],
      destination: `${target}/:path`,
      permanent: true,
    });
  }
  return redirects;
}
