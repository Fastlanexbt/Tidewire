// READ-ONLY production smoke test:  node scripts/smoke-prod.mjs <baseUrl> [publicInvoiceUrl]
//
// GET requests only. It never submits a form, never signs in, never sends a transaction and never sends a secret: the one
// protected endpoint is probed WITHOUT credentials and must refuse. Exit code 0 only if every check passes.
// Checks: the public pages, /api/health (database reachable, sync not stale, no secrets or versions), a real 404, the
// security headers (CSP without unsafe-eval, HSTS, nosniff, frame protection, no x-powered-by), no source maps, protected
// routes refusing anonymous callers, the sync endpoint refusing without its secret, and an optional public invoice page.
import process from 'node:process';

const [, , baseArg, invoiceArg] = process.argv;
if (!baseArg) {
  console.error('Usage: node scripts/smoke-prod.mjs <baseUrl> [publicInvoiceUrl]');
  process.exit(2);
}
const base = baseArg.replace(/\/+$/, '');
const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
};
const get = async (path, init = {}) => {
  const started = Date.now();
  const res = await fetch(path.startsWith('http') ? path : `${base}${path}`, {
    method: 'GET',
    redirect: 'manual',
    headers: { 'user-agent': 'tidewire-smoke/1', ...init.headers },
    signal: AbortSignal.timeout(60_000),
  });
  return { res, ms: Date.now() - started };
};

console.log(`Smoke test of ${base}\n`);
if (!base.startsWith('https://') && !/^http:\/\/(localhost|127\.0\.0\.1)/.test(base)) {
  check('the address is https', false, base);
}

// ── public pages ──────────────────────────────────────────────────────────────────────────────────────────
const pages = [
  ['/', 'Tidewire'],
  ['/docs', 'How it’s built'],
  ['/evidence', 'Evidence log'],
  ['/security', 'Security'],
  ['/privacy', 'Privacy policy'],
  ['/terms', 'Terms'],
  ['/login', 'Sign in'],
  ['/register', 'Tidewire'],
];
let home = null;
for (const [path, needle] of pages) {
  try {
    const { res, ms } = await get(path);
    const html = await res.text();
    check(
      `GET ${path} is 200 and has its content`,
      res.status === 200 && html.includes(needle),
      `${res.status}, ${ms} ms`,
    );
    if (path === '/') home = { res, html };
  } catch (error) {
    check(`GET ${path}`, false, String(error?.message ?? error).slice(0, 80));
  }
}

// ── health ────────────────────────────────────────────────────────────────────────────────────────────────
try {
  const { res } = await get('/api/health');
  const body = await res.json().catch(() => null);
  const keys = body ? Object.keys(body).sort().join(',') : '';
  check(
    '/api/health answers 200 with ok: true',
    res.status === 200 && body?.ok === true,
    `${res.status}`,
  );
  check('/api/health: the database is reachable', body?.database?.reachable === true);
  check(
    '/api/health: the payment sync is not stale',
    body?.stale === false && body?.indexer?.stale === false,
    body?.indexer
      ? `cursor ${body.indexer.cursorBlock}, head ${body.indexer.headBlock}, lag ${body.indexer.lag}, last sync ${body.indexer.ageSeconds === null ? 'never' : `${body.indexer.ageSeconds}s ago`}, last run ${body.indexer.lastRun?.trigger ?? 'none'}`
      : 'no sync data',
  );
  check(
    '/api/health: no secrets, no versions (only commit, database, indexer, stale)',
    keys === 'commit,database,indexer,ok,stale' &&
      !/postgres|secret|version|https?:/i.test(JSON.stringify(body)),
    keys,
  );
} catch (error) {
  check('/api/health', false, String(error?.message ?? error).slice(0, 80));
}

// ── the favicon ───────────────────────────────────────────────────────────────────────────────────────────
{
  const { res } = await get('/favicon.ico');
  const type = res.headers.get('content-type') ?? '';
  check(
    '/favicon.ico is served (200, an image)',
    res.status === 200 && /image\//.test(type),
    `${res.status} ${type}`,
  );
}

// ── a real 404 ────────────────────────────────────────────────────────────────────────────────────────────
{
  const { res } = await get(`/this-page-does-not-exist-${Date.now().toString(36)}`);
  check('an unknown address is a real 404', res.status === 404, `${res.status}`);
}

// ── security headers (on the landing page) ────────────────────────────────────────────────────────────────
if (home) {
  const h = home.res.headers;
  const csp = h.get('content-security-policy') ?? '';
  check(
    "CSP is present, default-src 'self', no unsafe-eval, no unsafe-inline scripts",
    /default-src 'self'/.test(csp) &&
      !/unsafe-eval/.test(csp) &&
      !/script-src[^;]*unsafe-inline/.test(csp),
  );
  check(
    'CSP forbids framing and plugins',
    /frame-ancestors 'none'/.test(csp) && /object-src 'none'/.test(csp),
  );
  check(
    'CSP lets the wallet page talk to QIE only',
    /connect-src[^;]*qie\.digital/.test(csp) &&
      !/connect-src[^;]*(127\.0\.0\.1|localhost)/.test(csp),
  );
  const hsts = h.get('strict-transport-security') ?? '';
  check(
    'HSTS is set for at least a year',
    Number(/max-age=(\d+)/.exec(hsts)?.[1] ?? 0) >= 31_536_000,
    hsts,
  );
  check('X-Content-Type-Options is nosniff', h.get('x-content-type-options') === 'nosniff');
  check('X-Frame-Options is DENY', (h.get('x-frame-options') ?? '').toUpperCase() === 'DENY');
  check('Referrer-Policy is set', Boolean(h.get('referrer-policy')));
  check('no x-powered-by header', !h.get('x-powered-by'));

  // no source maps: the script files the page loads must not point at one, and the .map must not exist
  const scripts = [...home.html.matchAll(/\/_next\/static\/[^"']+\.js/g)].map((m) => m[0]);
  const unique = [...new Set(scripts)].slice(0, 6);
  let published = 0;
  for (const script of unique) {
    const { res } = await get(script);
    const text = await res.text();
    if (/\/\/# sourceMappingURL=/.test(text.slice(-300))) published += 1;
    const map = await get(`${script}.map`);
    if (map.res.status === 200) published += 1;
  }
  check(
    'no source maps are published',
    unique.length > 0 && published === 0,
    `${unique.length} scripts checked`,
  );
} else {
  check('security headers (the landing page did not load)', false);
}

// ── protected routes refuse anonymous callers ─────────────────────────────────────────────────────────────
{
  const app = await get('/app');
  check(
    '/app sends an anonymous visitor to /login',
    [301, 302, 303, 307, 308].includes(app.res.status) &&
      /\/login/.test(app.res.headers.get('location') ?? ''),
    `${app.res.status}`,
  );
  const me = await get('/api/v1/me');
  check('/api/v1/me refuses an anonymous caller', me.res.status === 401, `${me.res.status}`);
  const sync = await get('/api/internal/sync'); // WITHOUT the secret: it must refuse (and does nothing)
  check(
    '/api/internal/sync refuses a call without the secret (401)',
    sync.res.status === 401,
    `${sync.res.status}`,
  );
}

// ── an optional public invoice page ───────────────────────────────────────────────────────────────────────
if (invoiceArg) {
  try {
    const { res } = await get(invoiceArg);
    const html = await res.text();
    check(
      'the public invoice page opens',
      res.status === 200 && /Tidewire|Pay|Invoice/i.test(html),
      `${res.status}`,
    );
  } catch (error) {
    check('the public invoice page opens', false, String(error?.message ?? error).slice(0, 80));
  }
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length} of ${results.length} checks passed.`);
if (failed.length > 0) {
  console.log('FAILED:');
  for (const f of failed) console.log(`  - ${f.name}`);
  process.exit(1);
}
console.log('SMOKE TEST PASSED (read-only: nothing was submitted, signed or sent).');
