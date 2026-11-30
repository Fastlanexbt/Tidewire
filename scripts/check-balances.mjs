/* global window */
// REAL-BROWSER CHECK of the shared wallet balances, for BOTH account types, with a wallet that holds QIE and is CONNECTED but NOT LINKED to the
// account (the case that used to show "USD 0.00" and a "Connect a wallet" prompt). LOCAL STACK ONLY (chain:node, contracts:deploy:local, a
// server with the dev email in DEV_LOG). The injected wallet is Hardhat #1: 10,000 QIE (it may also hold mQUSDC from an earlier run, so the
// expected QUSDC figure is read from the chain first).
//
//   DEV_LOG=<server output file> node scripts/check-balances.mjs
//
// For each of an Individual and a Business: no "Connect a wallet" text anywhere once the wallet is connected, the QIE and QUSDC rows on the home
// card / overview, Send, Receive, Swap, payouts and the wallet chip, never "USD 0.00" for a wallet with QIE, a refresh button that re-reads, the
// automatic 20 second refresh, and the friendly error when the RPC is down.
import { readFileSync } from 'node:fs';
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
  throw new Error('Set DEV_LOG to the server output file (the sign-in code is printed there).');
const RPC = process.env.LOCAL_RPC ?? 'http://127.0.0.1:8545';
const TOKEN = '0x5FbDB2315678afecb367f032d93F642f64180aa3';
const WALLET = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8'; // Hardhat #1
const WIDTH = Number(process.env.WIDTH ?? 375);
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
  throw new Error('no sign-in code in the log');
}
const rpc = async (method, params) => {
  const res = await fetch(RPC, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  const json = await res.json();
  if (json.error) throw new Error(json.error.message);
  return json.result;
};
const pad = (hex) => hex.padStart(64, '0');
const tokenBalance = async (who) =>
  BigInt(
    await rpc('eth_call', [
      { to: TOKEN, data: '0x70a08231' + pad(who.slice(2).toLowerCase()) },
      'latest',
    ]),
  );
/** 6-decimal units as the screens write them: "12.50". */
const two = (units) =>
  (Number(units) / 1e6).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 6,
  });
const quSdc = (units) => new RegExp('QUSDC\\s*' + two(units).replace('.', '\\.'));
async function mintQusdc(to, units) {
  const [from] = await rpc('eth_accounts', []);
  const data = '0x40c10f19' + pad(to.slice(2).toLowerCase()) + pad(units.toString(16));
  await rpc('eth_sendTransaction', [{ from, to: TOKEN, data }]);
  await sleep(2500);
}

// Client-side navigation (Next's router): a full page load would drop the injected test wallet's authorization.
const goClient = async (page, href) => {
  await page.evaluate((h) => window.next.router.push(h), href);
  await page.waitForURL((u) => u.pathname === href, { timeout: 60000 });
  await page.waitForLoadState('networkidle');
};
/** Waits until the main area's text satisfies `test`; returns that text (or the last text seen). */
async function mainText(page, test, timeout = 30000) {
  const deadline = Date.now() + timeout;
  let text = '';
  while (Date.now() < deadline) {
    text = (await page.locator('main').innerText()).replace(/\s+/g, ' ');
    if (test(text)) return text;
    await sleep(500);
  }
  return text;
}
const snip = (text) => text.slice(0, 170);

const browser = await launch();

async function run(kind) {
  step(`${kind}: sign up, no wallet linked`);
  const context = await newContext(browser, { width: WIDTH, height: 800, account: WALLET });
  context.setDefaultTimeout(120000);
  context.setDefaultNavigationTimeout(120000);
  await context.setExtraHTTPHeaders({
    'x-forwarded-for': `198.51.100.${((parseInt(stamp, 36) + kind.length) % 200) + 20}`,
  });
  const page = await context.newPage();
  const errors = trackErrors(page, kind);
  const email = `${stamp}${kind === 'BUSINESS' ? 'b' : 'i'}bal@example.com`;
  await page.goto(`${BASE}/register`, { waitUntil: 'networkidle' });
  for (let i = 0; i < 5; i++) {
    await page.getByLabel('Email').fill(email);
    if (await page.getByRole('button', { name: 'Continue', exact: true }).isEnabled()) break;
    await sleep(2000);
  }
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.getByText(`We sent a code to ${email}`).waitFor();
  await page.getByLabel('6-digit code').fill(await codeFor(email));
  await page.waitForURL((u) => u.pathname === '/start');
  if (kind === 'BUSINESS') {
    await page.getByRole('radio', { name: /Business/ }).click();
    await page.getByLabel('Your name').fill('Bal Owner');
    await page.getByLabel('Business name').fill(`Bal Studio ${stamp}`);
  } else {
    await page.getByRole('radio', { name: /Individual/ }).click();
    await page.getByLabel('Your name').fill('Bal Person');
    await page.getByText('Available').waitFor({ timeout: 60000 });
  }
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  const home = kind === 'BUSINESS' ? '/app' : '/home';
  await page.waitForURL((u) => u.pathname === home, { timeout: 120000 });
  await page.waitForLoadState('networkidle');

  step(`${kind}: nothing connected: the card offers "Connect a wallet"`);
  const before = await mainText(page, (t) => /Connect a wallet|Set up a wallet/.test(t), 20000);
  check(
    /Connect a wallet|Set up a wallet/.test(before),
    `disconnected: the connect prompt is there (${snip(before)})`,
  );

  const base = await tokenBalance(WALLET);
  step(`${kind}: connect the wallet from the chip (it is NOT linked to the account)`);
  await page.getByRole('button', { name: /connect a wallet/ }).click();
  await page.locator('[role="dialog"].tw-menu').getByRole('button', { name: 'QIE Wallet' }).click();
  await page
    .getByRole('button', { name: new RegExp(`^${WALLET.slice(0, 6)}`, 'i') })
    .waitFor({ timeout: 60000 });

  // the balances load (a skeleton first), then the price
  const text = await mainText(
    page,
    (t) => /QIE\s*10,000\.00/.test(t) && !/Getting the USD value/.test(t),
    40000,
  );
  check(
    !/Connect a wallet|Connect QIE Wallet or MetaMask/.test(text),
    'connected: no "Connect a wallet" prompt anywhere on the page',
  );
  check(/QIE\s*10,000\.00/.test(text), `the QIE balance is shown (${snip(text)})`);
  check(quSdc(base).test(text), `the QUSDC row shows the wallet's QUSDC (${two(base)})`);
  check(!/USD ?0\.00/.test(text), 'a wallet with QIE never shows "USD 0.00"');
  check(
    /USD ?[\d,]+\.\d+/.test(text) || /USD value unavailable/.test(text),
    `the total is a real dollar value, or says "USD value unavailable" (${snip(text)})`,
  );
  check(
    (await page.getByRole('button', { name: 'Refresh balance' }).count()) > 0,
    'there is a refresh button',
  );

  step(`${kind}: the wallet chip shows the same balances`);
  await page.getByRole('button', { name: new RegExp(`^${WALLET.slice(0, 6)}`, 'i') }).click();
  await sleep(1500);
  const menu = (await page.locator('[role="dialog"].tw-menu').innerText()).replace(/\s+/g, ' ');
  check(
    /QIE\s*10,000\.00/.test(menu) && quSdc(base).test(menu),
    `the chip menu lists QIE and QUSDC (${snip(menu)})`,
  );
  await page.keyboard.press('Escape');

  step(`${kind}: the other screens`);
  const pages =
    kind === 'BUSINESS'
      ? ['/app/swap', '/app/batches', '/app/payments/new']
      : ['/send/handle', '/receive/deposit', '/swap'];
  for (const p of pages) {
    await goClient(page, p);
    const t = await mainText(page, (x) => /10,000\.00/.test(x) || /0x7099/.test(x), 30000);
    check(
      !/Connect a wallet|Connect a wallet first/.test(t),
      `${p}: no "Connect a wallet" with a wallet connected`,
    );
    if (!p.includes('receive') && !p.includes('payments/new')) {
      check(/QIE\s*10,000\.00/.test(t), `${p}: the QIE balance is shown (${snip(t)})`);
    }
    if (p.includes('send/handle') || p.includes('batches')) {
      check(/Link this wallet/.test(t), `${p}: offers "Link this wallet" (connected, not linked)`);
    }
    if (p.includes('receive'))
      check(/0x7099/.test(t), `${p}: shows the connected wallet's address`);
    check(!(await hasHorizontalOverflow(page)), `${p}: no horizontal scroll`);
  }

  step(`${kind}: every page, wallet connected but not linked: no stale connect prompt`);
  const sweep =
    kind === 'BUSINESS'
      ? [
          '/app',
          '/app/payments',
          '/app/payments/new',
          '/app/batches',
          '/app/recipients',
          '/app/invoices',
          '/app/invoices/new',
          '/app/links',
          '/app/swap',
        ]
      : [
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
  const stale =
    /Connect a wallet|Connect your wallet|No wallet connected|Connect QIE Wallet or MetaMask|Connect a wallet first/;
  for (const p of sweep) {
    await goClient(page, p);
    await sleep(2500);
    const t = (await page.locator('main').innerText()).replace(/\s+/g, ' ');
    check(
      !stale.test(t),
      `${p}: no "Connect a wallet" message (${stale.test(t) ? snip(t) : 'clean'})`,
    );
  }

  step(`${kind}: refresh, the 20 second timer, and the RPC being down`);
  await goClient(page, home);
  await mainText(page, (t) => /QIE\s*10,000\.00/.test(t), 30000);
  await mintQusdc(WALLET, 5_000_000n); // 5 QUSDC arrive
  await page.getByRole('button', { name: 'Refresh balance' }).first().click();
  const afterRefresh = await mainText(page, (t) => quSdc(base + 5_000_000n).test(t), 20000);
  check(
    quSdc(base + 5_000_000n).test(afterRefresh),
    `the refresh button re-reads: ${two(base + 5_000_000n)} QUSDC appears`,
  );
  await mintQusdc(WALLET, 2_500_000n);
  const afterTimer = await mainText(page, (t) => quSdc(base + 7_500_000n).test(t), 45000);
  check(
    quSdc(base + 7_500_000n).test(afterTimer),
    `with no click, the 20 second refresh picks up the next 2.50 QUSDC (${two(base + 7_500_000n)})`,
  );
  check(!/USD ?0\.00/.test(afterTimer), 'the total is not 0.00 once QUSDC arrives');

  // The RPC goes down: a first read in a fresh page shows the friendly error, never a raw one.
  const down = await context.newPage();
  await down.route(/127\.0\.0\.1:8545/, (route) => route.abort());
  await down.goto(`${BASE}${home}`, { waitUntil: 'networkidle' });
  await down.getByRole('button', { name: /connect a wallet/ }).click();
  await down
    .locator('[role="dialog"].tw-menu')
    .getByRole('button', { name: 'QIE Wallet' })
    .click()
    .catch(() => undefined);
  const downText = await mainText(
    down,
    (t) => /Couldn't load balance\. Try again\./.test(t),
    20000,
  );
  check(
    /Couldn't load balance\. Try again\./.test(downText),
    `RPC down: "Couldn't load balance. Try again." (${snip(downText)})`,
  );
  check(!/Error|fetch failed|ERR_|undefined/.test(downText), 'RPC down: no raw error text');
  await down.close();

  const violations = await axeViolations(page);
  check(
    violations.length === 0,
    `axe clean${violations.length ? ' ' + JSON.stringify(violations).slice(0, 200) : ''}`,
  );
  const real = errors.filter(
    (e) => !/status of (400|401|404|409|422|429)|ERR_FAILED|net::/.test(e),
  );
  check(
    real.length === 0,
    `no console errors${real.length ? ': ' + real.slice(0, 2).join(' | ') : ''}`,
  );
  await context.close();
}

await run('INDIVIDUAL');
await run('BUSINESS');
await browser.close();
console.log(state.failed ? '\nBALANCES CHECK FAILED' : '\nBALANCES CHECK PASSED');
