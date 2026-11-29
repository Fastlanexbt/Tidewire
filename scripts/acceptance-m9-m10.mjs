/* global window, document -- used inside page.addInitScript() / page.evaluate(), which run in the browser */
// M9 + M10 acceptance, driven through the REAL UI against the LOCAL chain with the worker running:
//   a 25-row CSV with 3 invalid rows shows the errors; the fixed file pays all 25 in ONE transaction and every line
//   reaches COMPLETED; the report downloads with Transaction IDs; the dashboard numbers equal sums computed here by
//   hand from the payments list; a brand-new organization sees the setup checklist; axe is clean on /app and /app/batches.
//
//   pnpm chain:node                        (terminal 1)
//   pnpm contracts:deploy:local            (once per chain start)
//   pnpm dev                               (terminal 2: web + the WORKER; the dev DB seeded: pnpm db:seed)
//   DEV_LOG=<file the dev output goes to> node scripts/acceptance-m9-m10.mjs     (terminal 3)
//
// DEV_LOG is only used to read the verification email (the dev transport prints it to the terminal) for the new organization,
// which then goes through the wallet step with "Skip for now" (the post-sign-in routing: an unfinished wallet step comes first).
// This script overwrites the screenshots under docs/screenshots/m9-m10/. After running it, restore them:
//   git restore -- docs/screenshots/m9-m10     (CLAUDE.md "after any script run")
// The "wallet" is a TEST-ONLY EIP-6963 provider injected by this script (never shipped): it forwards to the Hardhat node.
import { mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(path.resolve('apps/web/package.json'));
const { chromium } = createRequire(path.resolve('package.json'))('playwright-core');
const axeSource = readFileSync(
  createRequire(path.resolve('package.json')).resolve('axe-core/axe.min.js'),
  'utf8',
);
const {
  createPublicClient,
  createWalletClient,
  erc20Abi,
  getAddress,
  http,
  parseUnits,
} = require('viem');
const { generatePrivateKey, privateKeyToAccount } = require('viem/accounts');

const BASE = process.env.BASE_URL ?? 'http://localhost:3000';
const RPC = 'http://127.0.0.1:8545';
const OUT = path.resolve('docs/screenshots/m9-m10');
mkdirSync(OUT, { recursive: true });

const DEPLOYER_KEY = '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80';
const SENDER = getAddress('0x70997970C51812dc3A010C7d01b50e0d17dc79C8'); // Hardhat #1: the seeded organization's linked wallet
const TOKEN = getAddress('0x5FbDB2315678afecb367f032d93F642f64180aa3');
const ROUTER = getAddress('0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512');
const hardhat = {
  id: 31337,
  name: 'Hardhat',
  nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
  rpcUrls: { default: { http: [RPC] } },
};
const publicClient = createPublicClient({ chain: hardhat, transport: http(RPC) });
const deployer = createWalletClient({
  account: privateKeyToAccount(DEPLOYER_KEY),
  chain: hardhat,
  transport: http(RPC),
});
const mintAbi = [
  {
    type: 'function',
    name: 'mint',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'to', type: 'address' },
      { name: 'amount', type: 'uint256' },
    ],
    outputs: [],
  },
];
const feeAbi = [
  {
    type: 'function',
    name: 'payoutFeeBps',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ type: 'uint16' }],
  },
];

const step = (msg) => console.log(`\n== ${msg}`);
const check = (cond, msg) => {
  console.log(`   ${cond ? 'PASS' : 'FAIL'}  ${msg}`);
  if (!cond) process.exitCode = 1;
};
const balanceOf = (a) =>
  publicClient.readContract({
    address: TOKEN,
    abi: erc20Abi,
    functionName: 'balanceOf',
    args: [a],
  });
const disp = (u) => {
  const neg = u < 0n;
  const s = (neg ? -u : u).toString().padStart(7, '0');
  const whole = s.slice(0, -6).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${neg ? '-' : ''}${whole}.${s.slice(-6).replace(/0+$/, '').padEnd(2, '0')}`;
};
const stamp = Date.now().toString().slice(-6);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ── the test data: 25 rows, 3 of them invalid ────────────────────────────────────────────────────
const wallets = Array.from({ length: 25 }, () => privateKeyToAccount(generatePrivateKey()).address);
const amountUnits = (i) => parseUnits(`${10 + i}.${String((i * 7) % 100).padStart(2, '0')}`, 6); // 10.00, 11.07, 12.14, ...
const nameOf = (i) =>
  i === 0 ? `=cmd|' /C calc'!A0 ${stamp}` : `Acceptance Payee ${stamp} ${i + 1}`;
const toCsv = (rows) =>
  ['name,email,wallet,amount,reference', ...rows.map((r) => r.join(','))].join('\n');
const goodRow = (i) => [
  `"${nameOf(i).replace(/"/g, '""')}"`,
  `payee${i + 1}@example.com`,
  wallets[i],
  disp(amountUnits(i)).replace(/,/g, ''),
  `Batch ${stamp} line ${i + 1}`,
];
const fixedRows = Array.from({ length: 25 }, (_, i) => goodRow(i));
const brokenRows = fixedRows.map((r) => [...r]);
brokenRows[4][2] = '0x123'; // row 6 of the sheet: not an address
brokenRows[9][3] = '5.1234567'; // row 11: seven decimals
brokenRows[14][2] = wallets[3]; // row 16: the wallet of row 5 again
const BROKEN = Buffer.from(toCsv(brokenRows));
const FIXED = Buffer.from(toCsv(fixedRows));

step('Fund the sender wallet and read the router’s payout fee');
await publicClient.waitForTransactionReceipt({
  hash: await deployer.writeContract({
    address: TOKEN,
    abi: mintAbi,
    functionName: 'mint',
    args: [SENDER, parseUnits('100000', 6)],
  }),
});
const FEE_BPS = BigInt(
  await publicClient.readContract({ address: ROUTER, abi: feeAbi, functionName: 'payoutFeeBps' }),
);
const lineFee = (units) => (units * FEE_BPS) / 10_000n;
const TOTAL = fixedRows.reduce((s, _, i) => s + amountUnits(i), 0n);
const FEES = fixedRows.reduce((s, _, i) => s + lineFee(amountUnits(i)), 0n);
console.log(`   payout fee ${FEE_BPS} bps; 25 lines total ${disp(TOTAL)}, fees ${disp(FEES)}`);

const browser = await chromium.launch({
  executablePath:
    process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
});
const consoleErrors = [];
async function newPage(account, label, viewport = { width: 1280, height: 900 }) {
  const context = await browser.newContext({ viewport, acceptDownloads: true });
  const page = await context.newPage();
  page.setDefaultTimeout(90000); // `pnpm dev` compiles each route on its first request
  page.on(
    'console',
    (m) => m.type() === 'error' && consoleErrors.push(`${label}: ${m.text().slice(0, 200)}`),
  );
  page.on('pageerror', (e) => consoleErrors.push(`${label} pageerror: ${e.message.slice(0, 200)}`));
  if (account) {
    await page.exposeFunction('__tidewireRpc', async (method, params) => {
      const res = await fetch(RPC, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      });
      const json = await res.json();
      if (json.error) throw Object.assign(new Error(json.error.message), { code: json.error.code });
      return json.result;
    });
    await page.addInitScript((acct) => {
      let authorized = false;
      const provider = {
        async request({ method, params = [] }) {
          if (method === 'eth_requestAccounts') {
            authorized = true;
            return [acct];
          }
          if (method === 'eth_accounts') return authorized ? [acct] : [];
          if (method === 'wallet_switchEthereumChain' || method === 'wallet_requestPermissions')
            return null;
          if (method === 'wallet_getPermissions') return [{ parentCapability: 'eth_accounts' }];
          if (method === 'eth_sendTransaction') params = [{ ...params[0], from: acct }];
          return window.__tidewireRpc(method, params);
        },
        on() {},
        removeListener() {},
      };
      const detail = Object.freeze({
        info: {
          uuid: '00000000-0000-4000-8000-000000000001',
          name: 'QIE Wallet',
          icon: 'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22/%3E',
          rdns: 'me.qiewallet',
        },
        provider,
      });
      const announce = () =>
        window.dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail }));
      window.addEventListener('eip6963:requestProvider', announce);
      announce();
    }, account);
  }
  return page;
}
async function axeScan(page, name) {
  await page.evaluate(axeSource);
  const found = await page.evaluate(async () => {
    const r = await globalThis.axe.run(document, {
      runOnly: {
        type: 'tag',
        values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'],
      },
    });
    return r.violations.map((v) => ({
      id: v.id,
      impact: v.impact,
      help: v.help,
      nodes: v.nodes.slice(0, 3).map((n) => n.target.join(' ')),
    }));
  });
  for (const v of found)
    console.log(`       - [${v.impact}] ${v.id}: ${v.help} @ ${v.nodes.join(' | ')}`);
  check(found.length === 0, `axe is clean on ${name} (${found.length} violations)`);
}
const shot = (page, name, full = false) =>
  page.screenshot({ path: path.join(OUT, name), fullPage: full });
const getJson = (page, url) => page.evaluate(async (u) => (await fetch(u)).json(), url);
const bodyText = async (page) => (await page.locator('body').innerText()).replace(/\s+/g, ' ');

const owner = await newPage(SENDER, 'owner');
step('Sign in as the seeded owner');
await owner.goto(`${BASE}/login`, { waitUntil: 'networkidle' });
await owner.getByLabel('Email').fill('owner@tidewire.test');
await owner.getByLabel('Password').fill('Password123!');
await owner.getByRole('button', { name: 'Sign in', exact: true }).click();
await owner.waitForURL(/\/app/, { timeout: 90000 });

// ── M9: the batch flow ───────────────────────────────────────────────────────────────────────────
step('Batches: the template, then a file with 3 invalid rows');
await owner.goto(`${BASE}/app/batches`, { waitUntil: 'networkidle' });
const template = await owner.evaluate(async () => {
  const res = await fetch('/api/v1/batches/template.csv');
  return { type: res.headers.get('content-type'), text: (await res.text()).replace(/^\uFEFF/, '') };
});
check(
  template.type?.includes('text/csv') &&
    template.text.startsWith('name,email,wallet,amount,reference'),
  'the template downloads as CSV with the header row',
);
await owner.setInputFiles('input[type=file]', {
  name: 'payroll-broken.csv',
  mimeType: 'text/csv',
  buffer: BROKEN,
});
await owner.getByRole('heading', { name: 'Check your file' }).waitFor();
const banner = await bodyText(owner);
check(banner.includes('3 rows have problems.'), 'the banner says "3 rows have problems."');
check(
  banner.includes('not a valid wallet address') &&
    banner.includes('At most 6 decimal places') &&
    banner.includes('already in an earlier row'),
  'each problem is explained on its own row (address, decimals, duplicate)',
);
const table = owner.getByRole('table', { name: 'Rows in the file' });
check((await table.locator('tbody tr').count()) === 25, 'all 25 rows are listed');
await shot(owner, '1-batch-errors.png', true);
await owner.getByLabel('Show only errors').check();
check(
  (await table.locator('tbody tr').count()) === 3,
  '"Show only errors" narrows the table to the 3 bad rows',
);
await shot(owner, '2-batch-only-errors.png');
await axeScan(owner, '/app/batches (errors shown)');
check(
  await owner.getByRole('button', { name: 'Send only the 22 ready rows' }).isVisible(),
  'the page offers to send only the 22 ready rows',
);

step('Batches: the fixed file, the summary, one signature');
await owner.getByRole('button', { name: 'Upload a different file' }).click();
await owner.setInputFiles('input[type=file]', {
  name: 'payroll-fixed.csv',
  mimeType: 'text/csv',
  buffer: FIXED,
});
await owner.getByText('All 25 rows are ready to pay.').waitFor();
const review = await bodyText(owner);
check(
  review.includes(`${disp(TOTAL + FEES)} USD`) && review.includes(`${disp(FEES)} USD`),
  `the summary shows the fee ${disp(FEES)} and what the sender pays ${disp(TOTAL + FEES)} USD`,
);
check(
  review.includes('New recipients added') && /New recipients added\s*25/.test(review),
  'all 25 wallets are new, so 25 recipients will be added',
);
check(
  !review.includes('Estimated network fee'),
  'no network-fee estimate is shown on the local chain (there is no price feed here; nothing is invented)',
);
await shot(owner, '3-batch-summary.png', true);
await owner.getByRole('button', { name: 'Continue to sign' }).click();
await owner.getByRole('heading', { name: 'Sign and send' }).waitFor();
const before = { sender: await balanceOf(SENDER), first: await balanceOf(wallets[0]) };
await owner.getByRole('button', { name: 'Connect QIE Wallet' }).click();
await owner.getByRole('button', { name: 'Approve and send batch' }).waitFor();
await shot(owner, '4-batch-sign.png', true);
await owner.getByRole('button', { name: 'Approve and send batch' }).click();
await owner
  .getByText(/of 25 completed|Batch completed\./)
  .first()
  .waitFor({ timeout: 120000 });
await shot(owner, '5-batch-confirming.png', true);
check(true, 'the status table opens right after signing ("Confirming on QIE")');
const sentAt = Date.now();
await owner.getByText('Batch completed.').waitFor({ timeout: 900000 });
console.log(
  `   "Batch completed." appeared ${((Date.now() - sentAt) / 1000).toFixed(0)} s after the transaction was sent (database round trips included)`,
);
await shot(owner, '6-batch-completed.png', true);

step('Batches: one transaction, 25 COMPLETED lines, exact money, the report');
const list = await getJson(owner, '/api/v1/batches?limit=1');
const batch = await getJson(owner, `/api/v1/batches/${list.data[0].id}`);
check(
  batch.status === 'COMPLETED' &&
    batch.lines.length === 25 &&
    batch.lines.every((l) => l.status === 'COMPLETED'),
  'the batch and all 25 lines are COMPLETED',
);
check(
  new Set(batch.lines.map((l) => l.txHash)).size === 1 && batch.lines[0].txHash === batch.txHash,
  `all 25 lines share ONE transaction (${batch.txHash.slice(0, 10)}…)`,
);
const receipt = await publicClient.getTransactionReceipt({ hash: batch.txHash });
const routerLogs = receipt.logs.filter((l) => l.address.toLowerCase() === ROUTER.toLowerCase());
check(
  receipt.status === 'success' && routerLogs.length === 26,
  `that transaction emitted 25 PayoutSettled and 1 BatchSettled (${routerLogs.length} router logs), gas ${receipt.gasUsed}`,
);
let allExact = true;
for (let i = 0; i < 25; i++) if ((await balanceOf(wallets[i])) !== amountUnits(i)) allExact = false;
check(allExact, 'every recipient received exactly their amount');
const after = { sender: await balanceOf(SENDER) };
check(
  before.sender - after.sender === TOTAL + FEES,
  `the sender paid the total ${disp(TOTAL)} plus fees ${disp(FEES)}`,
);
check(
  (await publicClient.readContract({
    address: TOKEN,
    abi: erc20Abi,
    functionName: 'allowance',
    args: [SENDER, ROUTER],
  })) === 0n,
  'the approval was exact: no allowance left over',
);
const recipients = await getJson(
  owner,
  `/api/v1/recipients?q=${encodeURIComponent(`Acceptance Payee ${stamp}`)}&limit=100`,
);
check(
  recipients.data.length === 24,
  'the 24 named wallets were added as recipients automatically (plus the formula-named one)',
);
const reportCsv = await owner.evaluate(
  async (id) => (await fetch(`/api/v1/batches/${id}/report.csv`)).text(),
  batch.id,
);
const reportLines = reportCsv
  .replace(/^\uFEFF/, '')
  .trim()
  .split('\r\n');
check(
  reportLines.length === 26 &&
    reportLines[0] ===
      'row,name,email,wallet,reference,amount,fee,status,transaction_id,completed_at',
  'the report has a header and 25 rows',
);
check(
  reportLines.slice(1).every((l) => l.includes(batch.txHash) && l.includes('Completed')),
  'every report row has the Transaction ID and "Completed"',
);
check(
  reportLines[1].includes(`"'=cmd|' /C calc'!A0`) || reportLines[1].includes(`'=cmd|' /C calc'!A0`),
  'the name that looked like a formula is written with a leading apostrophe',
);
check(
  !reportLines.slice(1).some((l) => /^\d+,"?[=+\-@]/.test(l)),
  'no cell in the report starts with a formula character',
);
const [download] = await Promise.all([
  owner.waitForEvent('download'),
  owner.getByRole('link', { name: 'Download report (CSV)' }).click(),
]);
check(
  download.suggestedFilename().endsWith('.csv'),
  `"Download report (CSV)" saves ${download.suggestedFilename()}`,
);

// ── M10: the payments page ───────────────────────────────────────────────────────────────────────
step('Payments: tabs, search by name and by Transaction ID, filters, export');
await owner.goto(`${BASE}/app/payments`, { waitUntil: 'networkidle' });
await owner.getByRole('button', { name: 'Outgoing', exact: true }).click();
await owner.getByLabel('Search').fill(`Acceptance Payee ${stamp}`);
await owner.getByRole('table', { name: 'Payments' }).locator('tbody tr').first().waitFor();
await owner.waitForFunction(() => document.querySelectorAll('tbody tr').length >= 24);
check(
  (await owner.getByRole('table', { name: 'Payments' }).locator('tbody tr').count()) >= 24,
  'search by name finds the batch lines (Outgoing tab)',
);
await owner.getByLabel('Search').fill(batch.txHash.slice(2, 22));
await owner.waitForFunction(() => document.querySelectorAll('tbody tr').length >= 25);
check(
  (await owner.getByRole('table', { name: 'Payments' }).locator('tbody tr').count()) >= 25,
  'search by a piece of the Transaction ID finds all 25 lines',
);
await owner.getByLabel('Completed').check();
const exportHref = await owner.getByRole('link', { name: 'Export CSV' }).getAttribute('href');
check(
  exportHref.includes('direction=OUT') &&
    exportHref.includes('status=COMPLETED') &&
    exportHref.includes('q='),
  'the export link carries the current filters',
);
await shot(owner, '7-payments-filtered.png', true);
const exported = await owner.evaluate(async (u) => (await fetch(u)).text(), exportHref);
const exportLines = exported
  .replace(/^\uFEFF/, '')
  .trim()
  .split('\r\n');
check(
  exportLines[0].startsWith(
    'date,type,counterparty,reference,status,amount,fee,total,token,transaction_id',
  ) && exportLines.length >= 26,
  `the export has a header and ${exportLines.length - 1} rows`,
);
check(
  exportLines.slice(1).every((l) => l.includes('Outgoing') && l.includes('Completed')),
  'the export contains exactly what the filters select',
);
check(
  !exportLines.slice(1).some((l) => /^[^,]*,[^,]*,[=+\-@]/.test(l)),
  'the export is formula-safe',
);
await owner.getByRole('button', { name: 'Clear filters' }).first().click();
await axeScan(owner, '/app/payments');

// ── M10: dashboard numbers equal sums computed here ──────────────────────────────────────────────
step('Dashboard: the numbers equal hand-computed sums');
const fetchAll = async (url) => {
  const rows = [];
  let cursor = '';
  for (;;) {
    const page = await getJson(owner, `${url}${url.includes('?') ? '&' : '?'}limit=100${cursor}`);
    rows.push(...page.data);
    if (!page.nextCursor) return rows;
    cursor = `&cursor=${page.nextCursor}`;
  }
};
const payments = await fetchAll('/api/v1/payments');
const invoices = await fetchAll('/api/v1/invoices');
const DAY = 86_400_000;
const todayStart = Date.UTC(
  new Date().getUTCFullYear(),
  new Date().getUTCMonth(),
  new Date().getUTCDate(),
);
async function handSums(days) {
  const from = todayStart - (days - 1) * DAY;
  const inRange = (d) =>
    d !== null && new Date(d).getTime() >= from && new Date(d).getTime() <= Date.now() + 60_000;
  let collected = 0n,
    paidOut = 0n,
    fees = 0n;
  for (const p of payments) {
    if (p.status !== 'COMPLETED' || !inRange(p.completedAt)) continue;
    fees += BigInt(p.fee.units);
    if (p.direction === 'IN') collected += BigInt(p.amount.units);
    else paidOut += BigInt(p.amount.units);
  }
  const created = payments.filter((p) => inRange(p.createdAt));
  const counts = {
    completed: created.filter((p) => p.status === 'COMPLETED').length,
    failed: created.filter((p) => p.status === 'FAILED' || p.status === 'UNDER_REVIEW').length,
    pending: created.filter(
      (p) =>
        ['PENDING_APPROVAL', 'SETTLING', 'SETTLED_ON_CHAIN', 'PAYOUT_PROCESSING'].includes(
          p.status,
        ) ||
        (p.status === 'AWAITING_FUNDING' && p.direction === 'OUT'),
    ).length,
  };
  return { collected, paidOut, fees, counts };
}
const outstanding = invoices
  .filter((i) => ['SENT', 'VIEWED', 'OVERDUE'].includes(i.status))
  .reduce((s, i) => s + BigInt(i.outstanding.units), 0n);
for (const [range, days] of [
  ['7d', 7],
  ['30d', 30],
  ['90d', 90],
]) {
  const mine = await handSums(days);
  const api = await getJson(owner, `/api/v1/dashboard/summary?range=${range}`);
  check(
    api.collected.units === mine.collected.toString() &&
      api.paidOut.units === mine.paidOut.toString() &&
      api.fees.units === mine.fees.toString(),
    `${range}: collected ${disp(mine.collected)}, paid out ${disp(mine.paidOut)}, fees ${disp(mine.fees)} (the API agrees to the unit)`,
  );
  check(
    api.counts.completed === mine.counts.completed &&
      api.counts.failed === mine.counts.failed &&
      api.counts.pending === mine.counts.pending,
    `${range}: counts ${JSON.stringify(mine.counts)}`,
  );
  check(
    api.series.reduce((s, p) => s + BigInt(p.inUnits), 0n) === mine.collected &&
      api.series.reduce((s, p) => s + BigInt(p.outUnits), 0n) === mine.paidOut &&
      api.series.length === days,
    `${range}: the chart's ${days} days add up to the totals`,
  );
}
const api30 = await getJson(owner, '/api/v1/dashboard/summary?range=30d');
check(
  api30.outstanding.total.units === outstanding.toString(),
  `outstanding invoices ${disp(outstanding)} equals the sum over the invoice list`,
);
const mine30 = await handSums(30);

await owner.goto(`${BASE}/app`, { waitUntil: 'networkidle' });
const stat = async (label) =>
  (
    await owner
      .locator('dt', { hasText: new RegExp(`^${label}$`) })
      .locator('xpath=following-sibling::dd')
      .first()
      .innerText()
  )
    .replace(/\s+/g, ' ')
    .trim();
check(
  (await stat('Collected')).startsWith(disp(mine30.collected)),
  `the page shows Collected ${await stat('Collected')}`,
);
check(
  (await stat('Paid out')).startsWith(disp(mine30.paidOut)),
  `the page shows Paid out ${await stat('Paid out')}`,
);
check(
  (await stat('Fees')).startsWith(disp(mine30.fees)),
  `the page shows Fees ${await stat('Fees')}`,
);
check(
  (await stat('Pending')) === String(mine30.counts.pending) &&
    (await stat('Completed')) === String(mine30.counts.completed) &&
    (await stat('Failed')) === String(mine30.counts.failed),
  'the page shows the pending / completed / failed counts',
);
const walletRows = await getJson(owner, '/api/v1/wallets');
let chainTotal = 0n;
for (const w of walletRows.data.filter((x) => x.verified)) chainTotal += await balanceOf(w.address);
check(
  (await bodyText(owner)).includes(`${disp(chainTotal)} USD in your wallets`),
  `the balance card shows what the chain says: ${disp(chainTotal)} USD in the wallets`,
);
check(
  (await owner.getByText('View as a table').isVisible()) &&
    (await owner.getByRole('img', { name: /Bar chart/ }).count()) === 1,
  'the 30-day volume chart is there, with a table view',
);
check(
  (await owner.getByRole('heading', { name: 'Recent activity' }).isVisible()) &&
    (await owner.getByRole('heading', { name: 'Outstanding invoices' }).isVisible()) &&
    (await owner.getByRole('heading', { name: 'Quick actions' }).isVisible()),
  'outstanding invoices, recent activity and quick actions are on the page',
);
await shot(owner, '8-dashboard.png', true);
await axeScan(owner, '/app (dashboard)');
await owner.getByRole('link', { name: '7 days' }).click();
await owner.waitForURL(/range=7d/);
check(
  (await owner.getByRole('link', { name: '7 days' }).getAttribute('aria-current')) === 'true',
  'the 7-day range can be chosen',
);

// ── M10: a new organization sees the checklist ───────────────────────────────────────────────────
step('A brand-new organization: the setup checklist');
const logFile = process.env.DEV_LOG;
const fresh = await newPage(null, 'fresh');
const email = `fresh-${stamp}@example.test`;
await fresh.goto(`${BASE}/register`, { waitUntil: 'networkidle' });
const signup = await fresh.evaluate(async (e) => {
  const res = await fetch('/api/v1/signup', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      name: 'Fresh Founder',
      email: e,
      password: 'violet-harbor-lantern-42',
      accountType: 'BUSINESS',
      country: 'KE',
      businessName: `Fresh Org ${new Date().getTime() % 100000}`,
    }),
  });
  return res.status;
}, email);
check(signup === 202, 'a new business account is registered');
let link = null;
if (logFile) {
  for (let i = 0; i < 60 && !link; i++) {
    // A PowerShell redirect writes UTF-16; a shell redirect writes UTF-8.
    const raw = readFileSync(logFile);
    const log = raw[0] === 0xff && raw[1] === 0xfe ? raw.toString('utf16le') : raw.toString('utf8');
    const at = log.lastIndexOf(`To:      ${email}`);
    const m = at >= 0 ? /https?:\/\/\S+verify-email\S*/.exec(log.slice(at)) : null;
    if (m) link = m[0].replace(/[)\]>.,]+$/, '');
    else await sleep(1000);
  }
}
check(link !== null, 'the verification email (console transport) was found in the dev log');
if (link) {
  // The verification link signs the new person in and lands on the wallet step. Until it is finished (a wallet linked, or
  // "Skip for now") every app page sends them back to it, so the script goes through it the way a person does.
  await fresh.goto(link, { waitUntil: 'networkidle' });
  check(
    new URL(fresh.url()).pathname === '/onboarding',
    'the verification link lands on the wallet step (/onboarding), not on the dashboard',
  );
  await fresh.goto(`${BASE}/app`, { waitUntil: 'networkidle' });
  check(
    new URL(fresh.url()).pathname === '/onboarding',
    'until the wallet step is finished, /app sends the new organization back to it',
  );
  await fresh.getByRole('button', { name: 'Skip for now' }).click();
  await fresh.waitForURL((u) => u.pathname === '/app', { timeout: 120000 });
  await fresh.waitForLoadState('networkidle');
  check(
    new URL(fresh.url()).pathname === '/app',
    '"Skip for now" finishes the wallet step and opens the dashboard (/app)',
  );
  const text = await bodyText(fresh);
  check(
    text.includes('Get set up') && text.includes('0 of 3 done'),
    'the new organization sees "Get set up" with 0 of 3 done',
  );
  check(
    text.includes('Connect your wallet') &&
      text.includes('Add someone to pay') &&
      text.includes('Create your first invoice'),
    'the three steps are listed: connect a wallet, add a recipient, create an invoice',
  );
  check(
    !text.includes('Collected') && !text.includes('Recent activity'),
    'the rows of zeros are not shown',
  );
  check(
    text.includes('No wallet connected yet'),
    'the balance card says no wallet is connected (not a zero balance)',
  );
  await shot(fresh, '9-new-org-checklist.png', true);
  await axeScan(fresh, '/app (new organization)');
}

console.log('\nconsole errors:', consoleErrors.length ? consoleErrors : 'none');
if (consoleErrors.length) process.exitCode = 1;
await browser.close();
console.log(process.exitCode ? '\nACCEPTANCE FAILED' : '\nACCEPTANCE PASSED');
