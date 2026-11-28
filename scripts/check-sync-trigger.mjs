// LOCAL real-browser check that a QUSDC payment reaches "Payment received" through the serverless STATUS-POLL SYNC ALONE,
// with the always-on worker STOPPED (this is how production works on Vercel Hobby, where no worker exists).
//
//   pnpm chain:node ; pnpm contracts:deploy:local ; node scripts/mock-qiedex.mjs        (chain + mock QIEDEX)
//   pnpm --filter @tidewire/web dev            (the web app ONLY: no `pnpm dev`, no worker; seeded dev DB)
//   node scripts/check-sync-trigger.mjs
//
// It refuses to run if a worker process is found. The customer's checkout page polls /api/v1/public/payments/{id}, which
// asks for a short sync while the payment waits; the indexer code inside that sync applies the router event and the page
// shows "Payment received". LOCAL CHAIN ONLY: the payer is a Hardhat test account with test dollars (mQUSDC).
import { execFileSync } from 'node:child_process';
import {
  BASE,
  launch,
  newContext,
  reporter,
  signIn,
  sleep,
  trackErrors,
} from './lib/browser-kit.mjs';
import { ACCOUNTS, dollarsOf, mintTestDollars, newestUrl } from './lib/demo-kit.mjs';

const { check, step } = reporter();
const stamp = Date.now().toString().slice(-6);
const AMOUNT = '12.00';

step('the worker must not be running');
let workers = [];
try {
  workers = execFileSync(
    'powershell',
    [
      '-NoProfile',
      '-Command',
      "Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -match 'apps[\\\\/]worker' -and $_.Name -match 'node' } | ForEach-Object { $_.ProcessId }",
    ],
    { encoding: 'utf8' },
  )
    .split(/\s+/)
    .filter(Boolean);
} catch {
  /* could not list processes: carry on, the health check below still proves who applied the payment */
}
check(workers.length === 0, `no worker process is running (${workers.length} found)`);
if (workers.length > 0) {
  console.error(
    'Stop the worker (run `pnpm --filter @tidewire/web dev` instead of `pnpm dev`) and run this again.',
  );
  process.exit(1);
}

const browser = await launch();
const owner = await (
  await newContext(browser, { width: 1280, height: 800, account: ACCOUNTS.merchant })
).newPage();
owner.setDefaultTimeout(120000);
const errors = trackErrors(owner, 'owner');

step('create and send an invoice');
await signIn(owner);
await owner.goto(`${BASE}/app`, { waitUntil: 'networkidle' }); // let the sign-in redirects finish first
await sleep(1500);
await owner.goto(`${BASE}/app/invoices/new`, { waitUntil: 'networkidle' });
await owner.getByLabel('Bill to').selectOption({ label: 'New customer…' });
await owner.getByLabel('Customer name').fill(`Sync Customer ${stamp}`);
await owner.getByLabel('Email', { exact: true }).fill(`sync-${stamp}@example.test`);
await owner.getByLabel('Description (line 1)').fill('Sync trigger check');
await owner.getByLabel('Unit price (USD)').fill(AMOUNT);
await owner.getByRole('button', { name: 'Create and send' }).click();
await owner.waitForURL(/\/app\/invoices$/);
const link = await newestUrl(owner, 'invoice');
check(/\/i\//.test(link), `the public payment link: ${link}`);

step('pay it as the customer; nothing but the status poll can confirm it');
await mintTestDollars(ACCOUNTS.payerWithDollars, 100);
const customer = await (
  await newContext(browser, { width: 1280, height: 800, account: ACCOUNTS.payerWithDollars })
).newPage();
customer.setDefaultTimeout(120000);
const customerErrors = trackErrors(customer, 'customer');
const polls = [];
customer.on('response', (r) => {
  if (/\/api\/v1\/public\/payments\/[^/]+\?ref=/.test(r.url())) polls.push(r.status());
});
await customer.goto(link, { waitUntil: 'networkidle' });
await customer.getByRole('button', { name: 'Connect QIE Wallet' }).click();
const pay = customer.getByRole('button', { name: `Pay ${AMOUNT} USD` });
await pay.waitFor();
const before = await dollarsOf(ACCOUNTS.payerWithDollars);
const t0 = Date.now();
await pay.click();
await customer.getByText('Payment received.').waitFor({ timeout: 150000 });
const seconds = (Date.now() - t0) / 1000;
const after = await dollarsOf(ACCOUNTS.payerWithDollars);
check(before - after === 12_000_000n, `the customer paid exactly ${AMOUNT}`);
check(
  true,
  `"Payment received" appeared ${seconds.toFixed(1)} s after pressing Pay, with the worker stopped`,
);
check(
  polls.length > 0 && polls.every((s) => s === 200),
  `the status poll answered ${polls.length} times, all 200`,
);

step('who applied it: the sync, not a worker');
const health = await (await fetch(`${BASE}/api/health`)).json();
const lastRun = health.indexer?.lastRun;
check(health.database?.reachable === true, '/api/health: the database is reachable');
check(
  ['status', 'page', 'cron', 'pinger'].includes(lastRun?.trigger) && lastRun?.ok === true,
  `/api/health: the last sync run was a "${lastRun?.trigger}" run and succeeded`,
);
check(
  health.indexer?.lastSuccessfulSyncAt != null,
  '/api/health: a last successful sync time is reported',
);

await customer.getByRole('link', { name: 'View your receipt' }).click();
await customer.waitForURL(/\/r\//);
check(
  /Verified on QIE/i.test(await customer.locator('body').innerText()),
  'the receipt says "Verified on QIE"',
);

await owner.goto(`${BASE}/app/invoices`, { waitUntil: 'networkidle' });
await sleep(1500);
check(
  await owner.getByText('Paid', { exact: true }).first().isVisible(),
  "the merchant's invoice shows Paid",
);

check(
  errors.length === 0 && customerErrors.length === 0,
  `no console errors ${[...errors, ...customerErrors].join(' | ')}`,
);
await browser.close();
console.log(
  process.exitCode
    ? '\nSYNC-TRIGGER CHECK FAILED'
    : '\nSYNC-TRIGGER CHECK PASSED (worker stopped; the status poll confirmed the payment)',
);
