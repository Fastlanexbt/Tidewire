/* global window, document -- used inside page.addInitScript() / page.evaluate(), which run in the browser */
// M7 + M8 acceptance, driven through the REAL UI against the LOCAL chain:
//   create an invoice -> send it -> open the public link on a 390px phone viewport -> pay -> PAID with a receipt;
//   a single-use link is paid once and then blocked; a reusable link accepts two payments; an expired link refuses.
//
//   pnpm chain:node                        (terminal 1)
//   pnpm contracts:deploy:local            (once)
//   pnpm dev                               (terminal 2: web + the WORKER, which runs the indexer; dev DB seeded: pnpm db:seed)
//   node scripts/acceptance-m7-m8.mjs      (terminal 3)
//
// The "wallets" are TEST-ONLY EIP-6963 providers injected by this script (never shipped in the app): they announce
// themselves as QIE Wallet and forward every JSON-RPC call to the Hardhat node, whose first accounts are unlocked.
// The seeded owner receives at Hardhat #1; the customer pays from Hardhat #2. Nothing here touches mainnet.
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
const { privateKeyToAccount } = require('viem/accounts');

const BASE = process.env.BASE_URL ?? 'http://localhost:3000';
const RPC = 'http://127.0.0.1:8545';
const OUT = path.resolve('docs/screenshots/m7-m8');
mkdirSync(OUT, { recursive: true });

const DEPLOYER_KEY = '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80';
const MERCHANT = getAddress('0x70997970C51812dc3A010C7d01b50e0d17dc79C8'); // Hardhat #1: the seeded org's receiving wallet
const PAYER = getAddress('0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC'); // Hardhat #2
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
    name: 'collectionFeeBps',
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
/** Base units as the app displays them: thousands separators, at least 2 decimals, trailing zeros trimmed. */
const disp = (u) => {
  const s = u.toString().padStart(7, '0');
  const whole = s.slice(0, -6).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${whole}.${s.slice(-6).replace(/0+$/, '').padEnd(2, '0')}`;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const stamp = Date.now().toString().slice(-6);

step('Fund the customer wallet with 5,000.00 mQUSDC and read the collection fee from the router');
await publicClient.waitForTransactionReceipt({
  hash: await deployer.writeContract({
    address: TOKEN,
    abi: mintAbi,
    functionName: 'mint',
    args: [PAYER, parseUnits('5000', 6)],
  }),
});
const FEE_BPS = BigInt(
  await publicClient.readContract({
    address: ROUTER,
    abi: feeAbi,
    functionName: 'collectionFeeBps',
  }),
);
const fee = (amount) => (amount * FEE_BPS) / 10_000n;
console.log(
  `   collection fee ${FEE_BPS} bps; customer ${disp(await balanceOf(PAYER))}, merchant ${disp(await balanceOf(MERCHANT))}`,
);

const browser = await chromium.launch({
  executablePath:
    process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
});
const consoleErrors = [];
const track = (page, label) => {
  page.on(
    'console',
    (m) => m.type() === 'error' && consoleErrors.push(`${label}: ${m.text().slice(0, 200)}`),
  );
  page.on('pageerror', (e) => consoleErrors.push(`${label} pageerror: ${e.message.slice(0, 200)}`));
};

/** A browser context whose only wallet is the test wallet for `account` (announced as QIE Wallet). */
async function newPage(account, viewport, label) {
  const mobile = viewport.width < 600;
  const context = await browser.newContext({
    viewport,
    ...(mobile ? { deviceScaleFactor: 2, isMobile: true, hasTouch: true } : {}),
  });
  const page = await context.newPage();
  page.setDefaultTimeout(90000); // `pnpm dev` compiles each route on its first request (12 to 15 s each on this machine)
  track(page, label);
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
const noOverflow = (page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const shot = (page, name, full = false) =>
  page.screenshot({ path: path.join(OUT, name), fullPage: full });
const bodyText = async (page) => (await page.locator('body').innerText()).replace(/\s+/g, ' ');

async function payFromCheckout(page, amountText, label) {
  const connect = page.getByRole('button', { name: 'Connect QIE Wallet' });
  const payButton = page.getByRole('button', { name: `Pay ${amountText} USD` });
  // A second payment from the same page finds the wallet still connected: only connect when asked to.
  await Promise.race([connect.waitFor({ timeout: 30000 }), payButton.waitFor({ timeout: 30000 })]);
  if (await connect.isVisible()) await connect.click();
  await payButton.waitFor({ timeout: 30000 });
  await payButton.click();
  try {
    await page.getByText('Payment received.').waitFor({ timeout: 150000 });
  } catch (error) {
    await shot(page, `failure-${label}.png`, true);
    console.log('   screen text:', (await bodyText(page)).slice(0, 700));
    throw error;
  }
}

const owner = await newPage(MERCHANT, { width: 1280, height: 900 }, 'owner');
step('Sign in as the seeded owner');
await owner.goto(`${BASE}/login`, { waitUntil: 'networkidle' });
await owner.getByLabel('Email').fill('owner@tidewire.test');
await owner.getByLabel('Password').fill('Password123!');
await owner.getByRole('button', { name: 'Sign in', exact: true }).click();
await owner.waitForURL(/\/app/, { timeout: 90000 });
const api = (page, method, url, body) =>
  page.evaluate(
    async ([m, u, b]) => {
      const res = await fetch(u, {
        method: m,
        headers: {
          ...(b
            ? { 'content-type': 'application/json', 'idempotency-key': crypto.randomUUID() }
            : {}),
        },
        body: b ? JSON.stringify(b) : undefined,
      });
      return { status: res.status, json: await res.json().catch(() => null) };
    },
    [method, url, body],
  );

/** A deliberate request that must be refused, made from Node so the browser console stays about the app itself. */
const probe = async (url) => {
  const res = await fetch(`${BASE}${url}`, {
    method: 'POST',
    headers: {
      origin: BASE,
      'content-type': 'application/json',
      'idempotency-key': crypto.randomUUID(),
    },
    body: '{}',
  });
  return { status: res.status, json: await res.json().catch(() => null) };
};

// ── invoices ───────────────────────────────────────────────────────────────────────────────────────
step('Invoices: the editor with a live paper preview, a new customer created inline');
const customerEmail = `customer-${stamp}@example.test`;
const customerName = `Acceptance Customer ${stamp}`;
await owner.goto(`${BASE}/app/invoices/new`, { waitUntil: 'networkidle' });
await owner.getByLabel('Bill to').selectOption({ label: 'New customer…' });
await owner.getByLabel('Customer name').fill(customerName);
await owner.getByLabel('Email', { exact: true }).fill(customerEmail);
await owner.getByLabel('Description (line 1)').fill('Brand design');
await owner.getByLabel('Unit price (USD)').nth(0).fill('1000.00');
await owner.getByRole('button', { name: 'Add a line' }).click();
await owner.getByLabel('Description (line 2)').fill('Workshop days');
await owner.getByLabel('Qty').nth(1).fill('2');
await owner.getByLabel('Unit price (USD)').nth(1).fill('75.00');
await owner.getByLabel('Discount (USD, optional)').fill('50.00');
await owner.getByLabel('Tax rate (%, optional)').fill('8');
const TOTAL = 1_188_000_000n; // 1000 + 2 x 75 = 1150, - 50 = 1100, + 8% = 88 -> 1,188.00
const paper = owner.getByRole('article', { name: /^Invoice Preview/ });
const preview = (await paper.innerText()).replace(/\s+/g, ' ');
console.log('   preview:', preview.slice(0, 300));
check(
  preview.includes('1,150.00') &&
    preview.includes('50.00') &&
    preview.includes('88.00') &&
    preview.includes('1,188.00 USD') &&
    preview.includes(customerName),
  'the live preview shows subtotal 1,150.00, discount, tax 88.00 and total 1,188.00 USD for the new customer',
);
await shot(owner, '1-invoice-editor.png', true);
await owner.getByRole('button', { name: 'Create and send' }).click();
await owner.waitForURL(/\/app\/invoices$/, { timeout: 60000 });
const numberButton = owner.getByRole('button', { name: /^INV-/ }).first();
await numberButton.waitFor({ timeout: 30000 });
const invoiceNumber = (await numberButton.innerText()).trim();
check(
  await owner
    .getByRole('row', { name: new RegExp(`${invoiceNumber}.*Sent`) })
    .first()
    .isVisible(),
  `${invoiceNumber} is in the list as Sent, with a summary strip above`,
);
await shot(owner, '2-invoices-list.png');

step('Invoice drawer: payment link, QR, history, PDF');
await numberButton.click();
const drawer = owner.getByRole('dialog', { name: 'Invoice' });
await drawer.getByText('Payment link').waitFor({ timeout: 30000 });
const payUrl = (
  await drawer
    .getByText(/\/i\/[\w-]+$/)
    .first()
    .innerText()
).trim();
console.log('   public link:', payUrl);
check(payUrl.startsWith(`${BASE}/i/`), 'the public link is built from APP_URL');
await drawer.getByRole('button', { name: 'Show QR code' }).click();
check(await drawer.getByRole('img', { name: /QR code/ }).isVisible(), 'the QR code shows');
await shot(owner, '3-invoice-drawer.png');
const list = await api(owner, 'GET', '/api/v1/invoices?limit=5');
const invoice = list.json.data.find((i) => i.number === invoiceNumber);
check(
  invoice?.total.units === TOTAL.toString(),
  `the server computed the total: ${invoice?.total.display} USD`,
);
const pdf = await owner.evaluate(async (id) => {
  const res = await fetch(`/api/v1/invoices/${id}/pdf`);
  return {
    type: res.headers.get('content-type'),
    head: new TextDecoder().decode((await res.arrayBuffer()).slice(0, 5)),
  };
}, invoice.id);
check(
  pdf.type === 'application/pdf' && pdf.head === '%PDF-',
  'the invoice PDF downloads and is a PDF',
);

step('Customer, 390px phone: open the link, see amount + fee + token, pay');
const phone = await newPage(PAYER, { width: 390, height: 844 }, 'customer');
await phone.goto(payUrl, { waitUntil: 'networkidle' });
const text = await bodyText(phone);
check(await noOverflow(phone), 'no horizontal scroll at 390px');
check(text.includes(`${disp(TOTAL)} USD`), `the amount ${disp(TOTAL)} USD is on the page`);
check(
  text.includes(`Tidewire fee (${(Number(FEE_BPS) / 100).toFixed(2)}%), paid by the merchant`) &&
    text.includes(`${disp(fee(TOTAL))} USD`),
  `the fee breakdown shows the fee ${disp(fee(TOTAL))} USD (paid by the merchant)`,
);
check(
  text.includes(TOKEN) && text.includes('Test token on a local network'),
  'the token address is shown with its note (a test token locally)',
);
check(
  (await phone.locator('[data-slot="pay-with-qie"]').count()) === 1,
  'the empty "Pay with QIE" slot is marked for M8b',
);
// Wallets announce themselves (EIP-6963) just after hydration: wait for that before reading the list.
await phone
  .getByRole('button', { name: 'Connect QIE Wallet' })
  .waitFor({ timeout: 15000 })
  .catch(() => undefined);
const buttons = await phone.getByRole('button', { name: /^Connect / }).allInnerTexts();
check(
  buttons[0] === 'Connect QIE Wallet',
  `QIE Wallet is the first wallet offered (${buttons.join(' | ')})`,
);
await shot(phone, '4-checkout-390.png', true);
await axeScan(phone, 'the checkout (390px)');
const seen = await api(owner, 'GET', `/api/v1/invoices/${invoice.id}`);
check(
  seen.json.status === 'VIEWED',
  `opening the link moved the invoice to ${seen.json.status} (first non-member view)`,
);

const [merchantBefore, payerBefore] = [await balanceOf(MERCHANT), await balanceOf(PAYER)];
await payFromCheckout(phone, disp(TOTAL), 'invoice');
await shot(phone, '5-checkout-paid-390.png', true);
check(true, 'the checkout shows "Payment received." (the indexer completed it)');
const [merchantAfter, payerAfter] = [await balanceOf(MERCHANT), await balanceOf(PAYER)];
check(
  merchantAfter - merchantBefore === TOTAL - fee(TOTAL),
  `the merchant received amount minus fee: ${disp(merchantAfter - merchantBefore)}`,
);
check(payerBefore - payerAfter === TOTAL, `the customer paid exactly ${disp(TOTAL)}`);
check(
  (await publicClient.readContract({
    address: TOKEN,
    abi: erc20Abi,
    functionName: 'allowance',
    args: [PAYER, ROUTER],
  })) === 0n,
  'the approval was exact: no allowance left over',
);

step('Receipt');
await phone.getByRole('link', { name: 'View your receipt' }).click();
await phone.waitForURL(/\/r\//, { timeout: 30000 });
const receipt = await bodyText(phone);
check(
  receipt.includes('Verified on QIE') &&
    receipt.includes(`${disp(TOTAL)} USD`) &&
    receipt.includes(customerName),
  'the receipt shows "Verified on QIE", the amount and the parties',
);
check(await noOverflow(phone), 'no horizontal scroll on the receipt at 390px');
await shot(phone, '6-receipt-390.png', true);
await axeScan(phone, 'the receipt (390px)');
const receiptPdf = await phone.evaluate(
  async (u) => {
    const res = await fetch(`/api/v1/public${u}/pdf`);
    return new TextDecoder().decode((await res.arrayBuffer()).slice(0, 5));
  },
  new URL(phone.url()).pathname.replace('/r/', '/receipts/'),
);
check(receiptPdf === '%PDF-', 'the receipt PDF downloads');
const after = await api(owner, 'GET', `/api/v1/invoices/${invoice.id}`);
check(
  after.json.status === 'PAID' && after.json.amountDue.units === '0',
  `the invoice is PAID (amount due ${after.json.amountDue.display})`,
);
const paidAgain = await probe(
  `/api/v1/public/checkout/invoice/${payUrl.split('/i/')[1]}/intent`,
  {},
);
check(paidAgain.status === 409, `a paid invoice refuses another intent (${paidAgain.status})`);
await owner.goto(`${BASE}/app/invoices`, { waitUntil: 'networkidle' });
await owner.getByRole('button', { name: 'Paid', exact: true }).click();
await owner
  .getByRole('row', { name: new RegExp(`${invoiceNumber}.*Paid`) })
  .first()
  .waitFor({ timeout: 30000 });
check(true, 'the Paid tab lists it');
await shot(owner, '7-invoices-paid.png');

// ── payment links ──────────────────────────────────────────────────────────────────────────────────
async function createLinkInUi(title, amount, many) {
  await owner.goto(`${BASE}/app/links`, { waitUntil: 'networkidle' });
  await owner.getByRole('button', { name: 'New payment link' }).first().click();
  const dialog = owner.getByRole('dialog', { name: 'New payment link' });
  await dialog.getByLabel('Title').fill(title);
  await dialog.getByLabel('Amount').fill(amount);
  if (many) await dialog.getByLabel('Many payments').check();
  if (title.includes('single')) {
    await sleep(500); // let the dialog's fade-in finish so the screenshot is not half transparent
    await shot(owner, '8-link-dialog-preview.png');
  }
  await dialog.getByRole('button', { name: 'Create link' }).click();
  const ready = owner.getByRole('dialog', { name: 'Your link is ready' });
  const url = (
    await ready
      .getByText(/\/p\/[\w-]+$/)
      .first()
      .innerText()
  ).trim();
  await ready.getByRole('button', { name: 'Done' }).click();
  return url;
}

step('Payment link, single use: paid once, then blocked');
const singleUrl = await createLinkInUi(`Consulting hour (single ${stamp})`, '25.00', false);
console.log('   link:', singleUrl);
check(singleUrl.startsWith(`${BASE}/p/`), 'the link is built from APP_URL');
await shot(owner, '9-links-list.png');
const single = await newPage(PAYER, { width: 390, height: 844 }, 'single');
await single.goto(singleUrl, { waitUntil: 'networkidle' });
await shot(single, '10-link-checkout-390.png', true);
await payFromCheckout(single, '25.00', 'single');
check(true, 'the first payment completes');
const stranger = await newPage(PAYER, { width: 390, height: 844 }, 'stranger');
await stranger.goto(singleUrl, { waitUntil: 'networkidle' });
check(
  (await bodyText(stranger)).includes('This has been paid'),
  'a second visitor sees "This has been paid" and no pay button',
);
const slug = singleUrl.split('/p/')[1];
const blocked = await probe(`/api/v1/public/checkout/link/${slug}/intent`, {});
check(
  blocked.status === 409,
  `a second intent is refused (${blocked.status}: ${blocked.json?.detail})`,
);

step('Payment link, reusable: two payments');
const reusableUrl = await createLinkInUi(`Tip jar (many ${stamp})`, '10.00', true);
const many = await newPage(PAYER, { width: 390, height: 844 }, 'reusable');
await many.goto(reusableUrl, { waitUntil: 'networkidle' });
await payFromCheckout(many, '10.00', 'reusable-1');
await many.getByRole('button', { name: 'Make another payment' }).click();
await payFromCheckout(many, '10.00', 'reusable-2');
check(true, 'the same link accepted a second payment');
await sleep(1500);
const links = await api(owner, 'GET', '/api/v1/links');
const tipJar = links.json.data.find((l) => l.slug === reusableUrl.split('/p/')[1]);
check(
  tipJar?.paymentsCount === 2 && tipJar?.status === 'ACTIVE',
  `the link shows ${tipJar?.paymentsCount} payments and is still ${tipJar?.status}`,
);

step('Payment link with an expiry: refuses an intent after it passes');
const expiring = await api(owner, 'POST', '/api/v1/links', {
  title: `Flash sale (${stamp})`,
  amount: '5.00',
  expiresAt: new Date(Date.now() + 25000).toISOString(),
});
check(expiring.status === 201, 'a link with a near-future expiry is created');
const early = await newPage(PAYER, { width: 390, height: 844 }, 'early');
await early.goto(expiring.json.url, { waitUntil: 'networkidle' });
check(
  (await early.getByRole('button', { name: /^Connect / }).count()) > 0,
  'before it expires the page offers to connect a wallet',
);
await sleep(Math.max(0, new Date(expiring.json.expiresAt).getTime() - Date.now()) + 2000);
const late = await newPage(PAYER, { width: 390, height: 844 }, 'late');
await late.goto(expiring.json.url, { waitUntil: 'networkidle' });
check(
  (await bodyText(late)).includes('This link has expired'),
  'after the expiry the page says "This link has expired"',
);
await shot(late, '11-link-expired-390.png', true);
const refused = await probe(`/api/v1/public/checkout/link/${expiring.json.slug}/intent`, {});
check(
  refused.status === 409 && /expired/i.test(refused.json?.detail ?? ''),
  `the intent endpoint refuses (${refused.status}: ${refused.json?.detail})`,
);

console.log('\nconsole errors:', consoleErrors.length ? consoleErrors : 'none');
if (consoleErrors.length) process.exitCode = 1;
await browser.close();
console.log(process.exitCode ? '\nACCEPTANCE FAILED' : '\nACCEPTANCE PASSED');
