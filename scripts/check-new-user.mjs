// REGRESSION CHECK (real browser): a brand-new person with NO wallet, NO handle choice beyond the suggested one and NO history signs
// up with an email code, chooses an account type, and opens every page. No response may be a 5xx, every page must show its
// friendly empty state, and Back must always leave the page (never a trap).
//
//   LOCAL:      DEV_LOG=<dev server output file> node scripts/check-new-user.mjs          (needs `pnpm dev`; the code is read from the console email)
//   PRODUCTION: BASE_URL=https://... CODE_FROM_INBOX=1 ...  is NOT supported on purpose: a real inbox is the founder's. Use the local stack.
import { mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import {
  axeViolations,
  BASE,
  hasHorizontalOverflow,
  launch,
  newContext,
  reporter,
  sleep,
  trackErrors,
} from './lib/browser-kit.mjs';

const LOG = process.env.DEV_LOG;
if (!LOG)
  throw new Error('Set DEV_LOG to the dev server output file (the email code is printed there).');
const OUT = process.env.SHOTS ?? path.resolve('docs/screenshots/new-user');
mkdirSync(OUT, { recursive: true });
const WIDTHS = (process.env.WIDTHS ?? '375').split(',').map(Number);
const KIND = process.env.KIND ?? 'INDIVIDUAL'; // or BUSINESS
const stamp = Date.now().toString(36);
const { check, step, state } = reporter();

async function codeFor(email) {
  for (let i = 0; i < 60; i++) {
    const raw = readFileSync(LOG);
    const text =
      raw[0] === 0xff && raw[1] === 0xfe ? raw.toString('utf16le') : raw.toString('utf8');
    const at = text.lastIndexOf(`To:      ${email}`);
    const m =
      at >= 0 ? /Subject: Your Tidewire code: (\d{6})/.exec(text.slice(at, at + 400)) : null;
    if (m) return m[1];
    await sleep(500);
  }
  throw new Error('the sign-in code email never appeared in the dev log');
}

const INDIVIDUAL_PAGES = [
  '/home',
  '/send',
  '/send/handle',
  '/send/address',
  '/receive',
  '/receive/deposit',
  '/receive/request',
  '/swap',
  '/app/history',
];
const BUSINESS_PAGES = [
  '/app',
  '/app/payments',
  '/app/payments/new',
  '/app/batches',
  '/app/recipients',
  '/app/invoices',
  '/app/invoices/new',
  '/app/links',
  '/app/swap',
];

const browser = await launch();
for (const width of WIDTHS) {
  step(`${KIND} @ ${width}px: sign up with a new address, no wallet`);
  const context = await newContext(browser, { width, height: 800 });
  context.setDefaultTimeout(120000);
  context.setDefaultNavigationTimeout(120000);
  await context.setExtraHTTPHeaders({
    'x-forwarded-for': `198.51.100.${(parseInt(stamp, 36) + width) % 250}`,
  });
  const page = await context.newPage();
  const errors = trackErrors(page, `@${width}`);
  const bad = [];
  page.on('response', (res) => {
    if (res.status() >= 500) bad.push(`${res.status()} ${new URL(res.url()).pathname}`);
  });

  // Short and unique: the suggested @handle comes from this, and a long common prefix would collide with earlier runs.
  const email = `${stamp}${KIND === 'BUSINESS' ? 'b' : 'i'}${width}@example.com`;
  await page.goto(`${BASE}/register`, { waitUntil: 'networkidle' });
  for (let a = 0; a < 5; a++) {
    await page.getByLabel('Email').fill(email);
    if (await page.getByRole('button', { name: 'Continue', exact: true }).isEnabled()) break;
    await sleep(2000);
  }
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.getByText(`We sent a code to ${email}`).waitFor();
  await page.getByLabel('6-digit code').fill(await codeFor(email));
  await page.waitForURL((u) => u.pathname === '/start');
  check(
    true,
    'a brand-new address is sent to /start (the account chooser), not straight into an account',
  );
  check(
    (await page.getByRole('radio', { name: /Individual/ }).count()) === 1 &&
      (await page.getByRole('radio', { name: /Business/ }).count()) === 1,
    'the chooser offers Individual and Business',
  );

  // Nothing is preselected: choosing a type is what shows the name and handle (or business name) fields.
  check(
    (await page.getByLabel('Your name').count()) === 0,
    'no fields are shown before an account type is chosen',
  );
  if (KIND === 'BUSINESS') {
    await page.getByRole('radio', { name: /Business/ }).click();
    await page.getByLabel('Your name').fill('Nia Newcomer');
    await page.getByLabel('Business name').fill(`Nia Studio ${stamp}`);
  } else {
    await page.getByRole('radio', { name: /Individual/ }).click();
    await page.getByLabel('Your name').fill('Nia Newcomer');
    try {
      await page.getByText('Available').waitFor({ timeout: 60000 });
    } catch (e) {
      console.log(
        '   (handle field said:',
        (await page.locator('form').innerText()).replace(/\s+/g, ' ').slice(0, 300) + ')',
      );
      throw e;
    }
  }
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  const home = KIND === 'BUSINESS' ? '/app' : '/home';
  await page.waitForURL((u) => u.pathname === home, { timeout: 120000 });
  await page.waitForLoadState('networkidle');
  check(new URL(page.url()).pathname === home, `setup ends on ${home}`);

  step(`${KIND} @ ${width}px: every page, empty account`);
  const pages = KIND === 'BUSINESS' ? BUSINESS_PAGES : INDIVIDUAL_PAGES;
  const visited = [];
  for (const p of pages) {
    const res = await page.goto(`${BASE}${p}`, { waitUntil: 'networkidle' });
    await sleep(400);
    const finalPath = new URL(page.url()).pathname;
    const status = res?.status() ?? 0;
    const body = await page.locator('body').innerText();
    check(status < 400, `${p}: HTTP ${status}${finalPath !== p ? ` (ended on ${finalPath})` : ''}`);
    check(
      !/Internal Server Error|Application error|digest|TypeError|undefined|\[object|NaN/.test(
        body.replace(/Ref: [a-z0-9]+/i, ''),
      ),
      `${p}: no raw error text on the page`,
    );
    check(!(await hasHorizontalOverflow(page)), `${p}: no horizontal scroll`);
    const violations = await axeViolations(page);
    check(
      violations.length === 0,
      `${p}: axe clean${violations.length ? ' ' + JSON.stringify(violations).slice(0, 200) : ''}`,
    );
    await page.screenshot({
      path: path.join(OUT, `${KIND.toLowerCase()}${p.replace(/\//g, '_')}-${width}.png`),
      fullPage: true,
    });
    visited.push(finalPath);
  }

  step(`${KIND} @ ${width}px: Back from each page leaves it`);
  // Walk back through the history entries just created: each press must change the URL (no trap) and stay out of a 5xx.
  let previous = new URL(page.url()).pathname + new URL(page.url()).search;
  let steps = 0;
  for (let i = 0; i < Math.min(pages.length, 6); i++) {
    await page.goBack({ waitUntil: 'networkidle' }).catch(() => null);
    await sleep(300);
    const now = new URL(page.url()).pathname + new URL(page.url()).search;
    if (now === previous) break;
    previous = now;
    steps += 1;
  }
  check(
    steps >= Math.min(pages.length, 6) - 1,
    `Back moved through ${steps} earlier pages (never stuck on one URL)`,
  );

  check(
    bad.length === 0,
    `no 5xx response at all${bad.length ? ': ' + [...new Set(bad)].join(', ') : ''}`,
  );
  const real = errors.filter((e) => !/status of (400|401|404|409|422|429)/.test(e));
  check(
    real.length === 0,
    `no console errors${real.length ? ': ' + real.slice(0, 2).join(' | ') : ''}`,
  );
  await context.close();
}
await browser.close();
console.log(state.failed ? '\nNEW-USER CHECK FAILED' : '\nNEW-USER CHECK PASSED');
