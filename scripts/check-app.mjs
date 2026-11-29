// A Playwright journey through EVERY page of the app at 1280, 768 and 375 px: screenshots to docs/screenshots/reskin/app/,
// axe on each page, and a failure on horizontal overflow or console errors. Needs the LOCAL stack (`pnpm chain:node`,
// `pnpm contracts:deploy:local`, `pnpm dev` with the worker) and the seeded dev database; for realistic rows run
// `node scripts/acceptance-m7-m8.mjs` first. Test wallet only; nothing here touches mainnet.
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import {
  axeViolations,
  BASE,
  hasHorizontalOverflow,
  launch,
  newContext,
  reporter,
  signIn,
  sleep,
  trackErrors,
} from './lib/browser-kit.mjs';

const OUT = path.resolve('docs/screenshots/reskin/app');
mkdirSync(OUT, { recursive: true });
const MERCHANT = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8'; // Hardhat #1, the seeded org's receiving wallet
const { check, step } = reporter();
const VIEWPORTS = [
  ['1280', 1280, 900],
  ['768', 768, 1024],
  ['375', 375, 812],
];

const browser = await launch();

// Sign in once and reuse the session for every viewport.
step('Sign in as the seeded owner');
const loginContext = await newContext(browser, { width: 1280, height: 900, account: MERCHANT });
const loginPage = await loginContext.newPage();
loginPage.setDefaultTimeout(120000);
await signIn(loginPage);
const storageState = await loginContext.storageState();
// Public links come from the app's own API, so the script needs no knowledge of ids.
const api = async (url) => (await loginContext.request.get(`${BASE}${url}`)).json();
const invoices = (await api('/api/v1/invoices?limit=10')).data ?? [];
// an UNPAID invoice and an ACTIVE link, so the live pay card (confirmation panel, wallet) is what gets photographed
const sent =
  invoices.find((i) => ['SENT', 'VIEWED', 'OVERDUE'].includes(i.status)) ??
  invoices.find((i) => i.status !== 'DRAFT') ??
  invoices[0];
const invoiceDetail = sent ? await api(`/api/v1/invoices/${sent.id}`) : null;
const links = (await api('/api/v1/links')).data ?? [];
const payments = (await api('/api/v1/payments?limit=25')).data ?? [];
const completed = payments.find((p) => p.status === 'COMPLETED' && p.direction === 'IN');
console.log(
  `   data: ${invoices.length} invoices, ${links.length} links, ${payments.length} payments (${completed ? 'a completed one for the receipt' : 'none completed'})`,
);
await loginContext.close();

const path_ = (url) => (url ? new URL(url).pathname : null);
const PAGES = [
  // [name, path, needsSession]
  ['dashboard', '/app', true],
  ['payments', '/app/payments', true],
  ['payments-new', '/app/payments/new', true],
  ['batches', '/app/batches', true],
  ['recipients', '/app/recipients', true],
  ['invoices', '/app/invoices', true],
  ['invoices-new', '/app/invoices/new', true],
  ['links', '/app/links', true],
  ['checkout-invoice', path_(invoiceDetail?.publicUrl), false],
  [
    'checkout-link',
    links.find((l) => l.status === 'ACTIVE')
      ? path_(links.find((l) => l.status === 'ACTIVE').url)
      : null,
    false,
  ],
  ['receipt', completed ? `/r/${completed.id}` : null, false],
  ['login', '/login', false],
  ['login-password', '/login/password', false],
  ['register', '/register', false],
  ['forgot-password', '/forgot-password', false],
  ['verify-email', '/verify-email?email=someone%40example.test', false],
  ['not-found', '/this-page-does-not-exist', false],
];

for (const [label, width, height] of VIEWPORTS) {
  step(`${label}px`);
  for (const needsSession of [true, false]) {
    const context = await newContext(browser, {
      width,
      height,
      account: MERCHANT,
      storageState: needsSession ? storageState : undefined,
    });
    const page = await context.newPage();
    page.setDefaultTimeout(120000);
    const errors = trackErrors(page, label);
    for (const [name, url, session] of PAGES) {
      if (session !== needsSession) continue;
      if (!url) {
        console.log(`   skip  ${name}: no data for it in this database`);
        continue;
      }
      // The 404 page is visited on its own untracked tab: a deliberate 404 makes the browser log "Failed to load resource".
      const tab = name === 'not-found' ? await context.newPage() : page;
      await tab.goto(`${BASE}${url}`, { waitUntil: 'networkidle' });
      await sleep(900);
      await tab.screenshot({ path: path.join(OUT, `${name}-${label}.png`), fullPage: true });
      const overflow = await hasHorizontalOverflow(tab);
      const violations = await axeViolations(tab);
      if (tab !== page) await tab.close();
      violations.forEach((v) =>
        console.log(`       - [${v.impact}] ${v.id}: ${v.help} @ ${v.nodes.join(' | ')}`),
      );
      check(
        !overflow && violations.length === 0,
        `${name}: no overflow, axe clean (${violations.length} violations)`,
      );
    }
    // the shell's pieces at this size
    if (needsSession) {
      await page.goto(`${BASE}/app`, { waitUntil: 'networkidle' });
      if (width < 1024) {
        check(await page.locator('nav.tw-tabbar').isVisible(), 'the bottom tab bar is shown');
        await page.getByRole('button', { name: 'More' }).click();
        await sleep(400);
        check(await page.getByRole('dialog', { name: 'More' }).isVisible(), 'the More sheet opens');
        await page.screenshot({ path: path.join(OUT, `more-sheet-${label}.png`) });
        await page.keyboard.press('Escape');
      } else {
        check(
          await page.locator('aside nav[aria-label="Main"]').isVisible(),
          'the sidebar is shown',
        );
      }
      await page.getByRole('button', { name: /Connect wallet/ }).click();
      await sleep(400);
      check(
        await page.getByRole('button', { name: 'QIE Wallet' }).first().isVisible(),
        'the wallet chip lists QIE Wallet first',
      );
      await page.screenshot({
        path: path.join(OUT, `wallet-chip-${label}.png`),
        clip: { x: 0, y: 0, width, height: Math.min(height, 420) },
      });
    }
    check(
      errors.length === 0,
      `no console errors${errors.length ? ': ' + [...new Set(errors)].slice(0, 4).join(' | ') : ''}`,
    );
    await context.close();
  }
}
await browser.close();
console.log(process.exitCode ? '\nAPP CHECK FAILED' : '\nAPP CHECK PASSED');
