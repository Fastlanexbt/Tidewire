// READ-ONLY production smoke test:
//   node scripts/smoke-prod.mjs <baseUrl> [--invoice <url>] [--link <url>] [--receipt <url>]
// (the three page addresses can also come from SMOKE_INVOICE_URL / SMOKE_LINK_URL / SMOKE_RECEIPT_URL or scripts/smoke-targets.json)
//
// GET requests only. It never submits a form, never signs in, never sends a transaction and never sends a secret: the one
// protected endpoint is probed WITHOUT credentials and must refuse. Exit code 0 only if every check passes.
// Checks: the public pages, /api/health (database reachable, sync not stale, no secrets or versions), a real 404, the
// security headers (CSP without unsafe-eval, HSTS, nosniff, frame protection, no x-powered-by), no source maps, protected
// routes refusing anonymous callers, the sync endpoint refusing without its secret, and an optional public invoice page.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const argv = process.argv.slice(2);
const baseArg = argv.find((a) => !a.startsWith('--'));
// `--invoice <url>`; a bare second argument is the invoice address (the earlier usage).
const flag = (name) => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
};
const bare = argv.filter((a, i) => !a.startsWith('--') && !(argv[i - 1] ?? '').startsWith('--'));
const invoiceArg = bare[1];
if (!baseArg) {
  console.error(
    'Usage: node scripts/smoke-prod.mjs <baseUrl> [--invoice <url>] [--link <url>] [--receipt <url>]',
  );
  process.exit(2);
}
const base = baseArg.replace(/\/+$/, '');
const results = [];
const skipped = [];
// scripts/smoke-targets.json: { "invoice": "/i/…", "link": "/p/…", "receipt": "/r/…" } (public page addresses, no secrets).
const targetsFile = path.join(import.meta.dirname, 'smoke-targets.json');
const targets = existsSync(targetsFile) ? JSON.parse(readFileSync(targetsFile, 'utf8')) : {};
const fromTargets = (key) =>
  typeof targets[key] === 'string' && targets[key].trim() ? targets[key].trim() : undefined;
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
  ['/login/password', 'Sign in with a password'],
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

// ── what the landing page claims (the honesty rewrite of 30 Nov 2026) ─────────────────────────────────────────────────────
if (home) {
  const text = home.html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  check(
    'the landing page is "a payments app built on QIE" and says nothing about the QIE Oracle',
    text.includes('A payments app built on QIE') && !/oracle/i.test(text),
  );
  check(
    'QIE ID is only a "Coming soon" line, and nothing says "sign in with QIE Wallet"',
    text.includes('Coming soon: QIE ID names') && !/sign in with (a )?(QIE )?wallet/i.test(text),
  );
  check(
    'the page sets Open Graph and Twitter text that matches it',
    /<meta property="og:title" content="Tidewire: a payments app built on QIE"/.test(home.html) &&
      /<meta name="twitter:card" content="summary"/.test(home.html) &&
      /<meta name="twitter:title" content="Tidewire: a payments app built on QIE"/.test(home.html),
  );
  check(
    'the live proof links the verified router contract and the repository',
    /mainnet\.qie\.digital\/address\/0x30043743De382d54f03eA36236305ca06240F52d/.test(home.html) &&
      /github\.com\/Fastlanexbt\/Tidewire/.test(home.html),
  );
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

// ── the sign-in screens: one email field and no password (the email-code flow) ────────────────────────────
for (const path of ['/login', '/register']) {
  try {
    const { res } = await get(path);
    const html = await res.text();
    check(
      `${path} is the email-code screen: an email field, "Continue", no password field`,
      res.status === 200 &&
        /type="email"/.test(html) &&
        />Continue</.test(html) &&
        !/type="password"/.test(html),
    );
  } catch (error) {
    check(`${path} is the email-code screen`, false, String(error?.message ?? error).slice(0, 80));
  }
}
{
  // GET only, like everything here: the code endpoint takes POST, so a GET must be refused (and nothing is sent).
  const probe = await get('/api/v1/auth/code');
  check(
    '/api/v1/auth/code is POST-only (a GET is refused, nothing is sent)',
    probe.res.status === 405,
    `${probe.res.status}`,
  );
}

// ── protected routes refuse anonymous callers ─────────────────────────────────────────────────────────────
{
  const start = await get('/start');
  check(
    '/start sends an anonymous visitor to /login',
    [301, 302, 303, 307, 308].includes(start.res.status) &&
      /\/login/.test(start.res.headers.get('location') ?? ''),
    `${start.res.status}`,
  );
  const app = await get('/app');
  check(
    '/app sends an anonymous visitor to /login',
    [301, 302, 303, 307, 308].includes(app.res.status) &&
      /\/login/.test(app.res.headers.get('location') ?? ''),
    `${app.res.status}`,
  );
  // The Individual pages (a new account's first screens): an anonymous visitor is sent to /login, never shown a page or a 5xx.
  // (A signed-in new account cannot be made by a read-only script: scripts/check-new-user.mjs does that on the local stack.)
  for (const path of ['/home', '/send', '/send/address', '/receive', '/receive/request', '/swap']) {
    const page = await get(path);
    check(
      `${path} sends an anonymous visitor to /login`,
      [301, 302, 303, 307, 308].includes(page.res.status) &&
        /\/login/.test(page.res.headers.get('location') ?? ''),
      `${page.res.status}`,
    );
  }
  // The fast-confirmation endpoints take POST only: a GET is refused (405) and nothing is read from the chain or changed.
  const sample = '00000000-0000-4000-8000-000000000000';
  for (const path of [
    `/api/v1/payments/${sample}/confirm`,
    `/api/v1/batches/${sample}/confirm`,
    `/api/v1/public/payments/${sample}/confirm`,
  ]) {
    const probe = await get(path);
    check(
      `${path.replace(sample, '{id}')} is POST-only (a GET is refused)`,
      probe.res.status === 405,
      `${probe.res.status}`,
    );
  }
  const me = await get('/api/v1/me');
  check('/api/v1/me refuses an anonymous caller', me.res.status === 401, `${me.res.status}`);
  const sync = await get('/api/internal/sync'); // WITHOUT the secret: it must refuse (and does nothing)
  check(
    '/api/internal/sync refuses a call without the secret (401)',
    sync.res.status === 401,
    `${sync.res.status}`,
  );
}

// ── the three public money pages: one real invoice, one real payment link, one real receipt ───────────────
// These are the pages a customer actually uses. Their addresses are real records only the founder has (this script cannot
// make one: it never signs in or writes). Give them with --invoice/--link/--receipt, SMOKE_INVOICE_URL/SMOKE_LINK_URL/
// SMOKE_RECEIPT_URL, or once in scripts/smoke-targets.json. A page that is not given is reported as SKIPPED, never as passed.
// Only this site's own pages are opened: a full address on another host is refused.
const pageTargets = {
  invoice:
    flag('--invoice') ?? invoiceArg ?? process.env.SMOKE_INVOICE_URL ?? fromTargets('invoice'),
  link: flag('--link') ?? process.env.SMOKE_LINK_URL ?? fromTargets('link'),
  receipt: flag('--receipt') ?? process.env.SMOKE_RECEIPT_URL ?? fromTargets('receipt'),
};
const pageChecks = {
  invoice: { label: 'invoice', path: /^\/i\/[A-Za-z0-9_-]+\/?$/, content: /Invoice|Pay/i },
  link: { label: 'payment link', path: /^\/p\/[A-Za-z0-9_-]+\/?$/, content: /Pay/i },
  receipt: {
    label: 'receipt',
    path: /^\/r\/[A-Za-z0-9_-]+\/?$/,
    content: /Verified on QIE|Receipt/i,
  },
};
for (const [kind, spec] of Object.entries(pageChecks)) {
  const given = pageTargets[kind];
  const name = `the public ${spec.label} page opens`;
  if (!given) {
    skipped.push(name);
    console.log(
      `SKIP  ${name}  (no address given: --${kind} <url>, SMOKE_${kind.toUpperCase()}_URL or scripts/smoke-targets.json)`,
    );
    continue;
  }
  let url;
  try {
    url = new URL(given, `${base}/`);
  } catch {
    check(name, false, 'not a valid address');
    continue;
  }
  if (url.origin !== new URL(base).origin) {
    check(name, false, `refused: ${url.origin} is not ${new URL(base).origin}`);
    continue;
  }
  if (!spec.path.test(url.pathname)) {
    check(name, false, `unexpected path ${url.pathname}`);
    continue;
  }
  try {
    const { res, ms } = await get(url.href);
    const html = await res.text();
    check(
      name,
      res.status === 200 &&
        html.includes('Tidewire') &&
        spec.content.test(html) &&
        !/This page could not be found/i.test(html),
      `${res.status}, ${ms} ms`,
    );
  } catch (error) {
    check(name, false, String(error?.message ?? error).slice(0, 80));
  }
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length} of ${results.length} checks passed.`);
if (skipped.length > 0) {
  console.log(`${skipped.length} check(s) SKIPPED, not passed: ${skipped.join('; ')}`);
}
if (failed.length > 0) {
  console.log('FAILED:');
  for (const f of failed) console.log(`  - ${f.name}`);
  process.exit(1);
}
console.log('SMOKE TEST PASSED (read-only: nothing was submitted, signed or sent).');
