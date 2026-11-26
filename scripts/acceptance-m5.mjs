/* global window, document -- used inside page.addInitScript() and page.waitForFunction(), which run in the browser */
// M5 acceptance, driven through the REAL UI against the LOCAL chain:
//   create a recipient -> send 10.00 mQUSDC from a connected wallet -> the payment reaches "Confirming on QIE".
//
//   pnpm chain:node                        (terminal 1)
//   pnpm contracts:deploy:local            (once)
//   pnpm --filter @tidewire/web dev        (terminal 2; uses the dev database, seeded: pnpm db:seed)
//   node scripts/acceptance-m5.mjs         (terminal 3)
//
// The "wallet" is a TEST-ONLY EIP-6963 provider injected by this script (never shipped in the app): it announces
// itself as QIE Wallet and forwards every JSON-RPC call to the Hardhat node, whose first accounts are unlocked.
// It signs as Hardhat account #1, which is the wallet the seeded owner has linked. Nothing here touches mainnet.
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(path.resolve('apps/web/package.json'));
const { chromium } = createRequire(path.resolve('package.json'))('playwright-core');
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
const OUT = path.resolve('docs/screenshots/m5');
mkdirSync(OUT, { recursive: true });

// Hardhat's public development accounts (#0 deployer, #1 the seeded owner's wallet).
const DEPLOYER_KEY = '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80';
const SENDER = getAddress('0x70997970C51812dc3A010C7d01b50e0d17dc79C8');
// A fresh throwaway address every run, so it never collides with a seeded or earlier recipient.
const RECIPIENT = privateKeyToAccount(generatePrivateKey()).address;
const TOKEN = getAddress('0x5FbDB2315678afecb367f032d93F642f64180aa3');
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
const routerAbi = [
  {
    type: 'function',
    name: 'setFees',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'c', type: 'uint16' },
      { name: 'p', type: 'uint16' },
    ],
    outputs: [],
  },
];
const ROUTER = getAddress('0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512');
// PAYOUT_FEE_BPS=25 runs the same journey with a 0.25% payout fee (the app caches the fee for 60 s, so it waits).
const FEE_BPS = BigInt(process.env.PAYOUT_FEE_BPS ?? '0');
// WORKER=1: the worker (indexer) is running, so the payment must reach COMPLETED by itself, live on screen (M6).
const WORKER = process.env.WORKER === '1';
const setPayoutFee = async (bps) =>
  publicClient.waitForTransactionReceipt({
    hash: await deployer.writeContract({
      address: ROUTER,
      abi: routerAbi,
      functionName: 'setFees',
      args: [50, Number(bps)],
    }),
  });
const mockUsdcAbi = [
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
const fmt = (u) => (Number(u) / 1e6).toFixed(2);
/** Base units as the app displays them: at least 2 decimals, trailing zeros trimmed (10025000n -> "10.025"). */
const disp = (u) => {
  const s = u.toString().padStart(7, '0');
  const frac = s.slice(-6).replace(/0+$/, '').padEnd(2, '0');
  return `${s.slice(0, -6)}.${frac}`;
};

step('Fund the sender with 100.00 mQUSDC (MockUSDC.mint on the local chain)');
await publicClient.waitForTransactionReceipt({
  hash: await deployer.writeContract({
    address: TOKEN,
    abi: mockUsdcAbi,
    functionName: 'mint',
    args: [SENDER, parseUnits('100', 6)],
  }),
});
if (FEE_BPS > 0n) {
  step('Set the router payout fee to ' + FEE_BPS + ' bps and wait out the 60 s fee cache');
  await setPayoutFee(FEE_BPS);
  await new Promise((r) => setTimeout(r, 62000));
}
const senderBefore = await balanceOf(SENDER);
const recipientBefore = await balanceOf(RECIPIENT);
console.log(`   sender ${fmt(senderBefore)}  recipient ${fmt(recipientBefore)}`);

const browser = await chromium.launch({
  executablePath:
    process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
});
const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const page = await context.newPage();
const consoleErrors = [];
page.on('console', (m) => m.type() === 'error' && consoleErrors.push(m.text().slice(0, 200)));
page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${e.message.slice(0, 200)}`));

// The test-only wallet: node-side fetch to Hardhat (no CORS), announced through EIP-6963.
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
await page.addInitScript((account) => {
  let authorized = false;
  const provider = {
    async request({ method, params = [] }) {
      // Like a real wallet: no accounts are shared until the person approves the connection.
      if (method === 'eth_requestAccounts') {
        authorized = true;
        return [account];
      }
      if (method === 'eth_accounts') return authorized ? [account] : [];
      if (method === 'wallet_switchEthereumChain' || method === 'wallet_requestPermissions')
        return null;
      if (method === 'wallet_getPermissions') return [{ parentCapability: 'eth_accounts' }];
      if (method === 'eth_sendTransaction') params = [{ ...params[0], from: account }];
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
}, SENDER);

step('Sign in as the seeded owner (email + password)');
await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' });
await page.getByLabel('Email').fill('owner@tidewire.test');
await page.getByLabel('Password').fill('Password123!');
await page.getByRole('button', { name: 'Sign in', exact: true }).click();
await page.waitForURL(/\/app/, { timeout: 90000 });
check(
  /\/app$/.test(page.url()),
  `an onboarded person goes straight to /app (url: ${new URL(page.url()).pathname})`,
);

step(
  'Recipients: add one with a fresh wallet (typed in lower case on purpose: it must be checksummed)',
);
await page.goto(`${BASE}/app/recipients`, { waitUntil: 'networkidle' });
const name = `Acceptance Recipient ${Date.now().toString().slice(-5)}`;
await page.getByRole('button', { name: 'Add recipient' }).first().click();
const dialog = page.getByRole('dialog', { name: 'Add recipient' });
await dialog.getByLabel('Name').fill(name);
await dialog.getByLabel('Wallet address').fill(RECIPIENT.toLowerCase());
await dialog.getByLabel('Wallet address').blur();
check(
  await dialog.getByText(`Saved as ${RECIPIENT}`).isVisible(),
  'the form shows the checksummed address before saving',
);
await page.screenshot({ path: path.join(OUT, '1-add-recipient.png') });
await dialog.getByRole('button', { name: 'Add recipient' }).click();
await page.getByText('Recipient added').waitFor({ timeout: 30000 });
await page.getByRole('cell', { name }).first().waitFor();
check(true, `"${name}" is in the list`);
await page.getByLabel('Search recipients').fill(name.slice(-5));
await page.getByRole('cell', { name }).first().waitFor({ timeout: 20000 });
await page.waitForFunction(() => document.querySelectorAll('tbody tr').length === 1, null, {
  timeout: 20000,
});
check(true, 'search narrows the list to that one recipient');
await page.screenshot({ path: path.join(OUT, '2-recipients.png') });

step('Send payment: recipient -> amount -> review');
await page.goto(`${BASE}/app/payments/new`, { waitUntil: 'networkidle' });
await page.getByLabel('Search recipients').fill(name);
await page.getByRole('button', { name: new RegExp(name) }).click();
await page.getByLabel('Amount').fill('10.00');
await page.getByLabel('Description (optional)').fill('M5 acceptance');
await page.getByRole('button', { name: 'Review payment' }).click();
await page.getByRole('heading', { name: 'Review' }).waitFor({ timeout: 30000 });
const review = await page.locator('dl').innerText();
console.log('   ' + review.replace(/\n+/g, ' | '));
const FEE = (10_000_000n * FEE_BPS) / 10_000n;
const feeText = disp(FEE);
check(
  review.includes('Amount') &&
    review.includes('10.00 USD') &&
    review.includes('Tidewire fee (' + (Number(FEE_BPS) / 100).toFixed(2) + '%)') &&
    review.includes(feeText + ' USD') &&
    review.includes('You pay') &&
    review.includes(disp(10_000_000n + FEE) + ' USD'),
  'the fee breakdown shows the amount, the live payout fee and the total the sender pays',
);
await page.screenshot({ path: path.join(OUT, '3-review.png') });
await page.getByRole('button', { name: 'Continue to sign' }).click();
await page.getByRole('heading', { name: 'Sign and send' }).waitFor({ timeout: 30000 });

step('Sign: connect the wallet (QIE Wallet is listed first), approve and send');
const connectButtons = await page.getByRole('button', { name: /^Connect / }).allInnerTexts();
console.log('   wallet buttons:', connectButtons.join(' | '));
check(connectButtons[0] === 'Connect QIE Wallet', 'QIE Wallet is the first wallet offered');
await page.screenshot({ path: path.join(OUT, '4-sign-connect.png') });
await page.getByRole('button', { name: 'Connect QIE Wallet' }).click();
await page.getByRole('button', { name: 'Approve and send' }).waitFor({ timeout: 30000 });
check(
  true,
  "the wallet is connected on chain 31337 and is one of the organization's linked wallets",
);
await page.getByRole('button', { name: 'Approve and send' }).click();
try {
  // With the worker running the indexer can finish before this screen first renders (it then opens as completed).
  await page
    .getByText(
      WORKER
        ? /Payment sent\. We.re confirming it on QIE|Payment completed\./
        : /Payment sent\. We.re confirming it on QIE/,
    )
    .first()
    .waitFor({ timeout: 90000 });
} catch (error) {
  await page.screenshot({ path: path.join(OUT, 'failure-sending.png') });
  console.log(
    '   screen text:',
    (await page.locator('main').innerText()).replace(/\s+/g, ' ').slice(0, 600),
  );
  throw error;
}
await page.screenshot({ path: path.join(OUT, '5-confirming.png') });
check(true, 'the screen says "Payment sent. We\'re confirming it on QIE."');
if (WORKER) {
  const sentAt = Date.now();
  await page.getByText('Payment completed.').waitFor({ timeout: 180000 });
  console.log(
    `   "Payment completed." is on the open screen ${((Date.now() - sentAt) / 1000).toFixed(1)} s after "Approve and send" returned (nothing clicked)`,
  );
  await page.screenshot({ path: path.join(OUT, '5b-completed.png') });
  check(
    true,
    'the send screen shows "Payment completed." (the indexer completed it; the screen updated itself or opened as completed)',
  );
}
step('Verify on chain and in the API');
const senderAfter = await balanceOf(SENDER);
const recipientAfter = await balanceOf(RECIPIENT);
check(
  recipientAfter - recipientBefore === 10_000_000n,
  `recipient received exactly 10.00 (${fmt(recipientBefore)} -> ${fmt(recipientAfter)})`,
);
check(
  senderBefore - senderAfter === 10_000_000n + FEE,
  `sender paid 10.00 plus the fee of ${disp(FEE)} (${fmt(senderBefore)} -> ${fmt(senderAfter)})`,
);
const list = await page.evaluate(async () => (await fetch('/api/v1/payments?limit=5')).json());
const mine = list.data.find((p) => p.description === 'M5 acceptance');
console.log(`   payment ${mine?.id}: status ${mine?.status}, txHash ${mine?.txHash}`);
check(
  WORKER ? mine?.status === 'COMPLETED' : mine?.status === 'SETTLING',
  WORKER
    ? 'the payment is COMPLETED (only the indexer can do that)'
    : 'the payment is SETTLING ("Confirming on QIE"); only the indexer (M6) can complete it',
);
check(/^0x[0-9a-f]{64}$/.test(mine?.txHash ?? ''), 'the Transaction ID was recorded');
const approvals = await publicClient.readContract({
  address: TOKEN,
  abi: erc20Abi,
  functionName: 'allowance',
  args: [SENDER, getAddress('0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512')],
});
check(approvals === 0n, 'the approval was exact: the router has no allowance left over');

step('Payments list: row opens the detail drawer with the timeline and Transaction ID');
await page.goto(`${BASE}/app/payments`, { waitUntil: 'networkidle' });
await page.getByRole('button', { name }).first().click();
const drawer = page.getByRole('dialog', { name: 'Payment details' });
await drawer
  .getByText(WORKER ? 'Completed' : 'Confirming on QIE')
  .first()
  .waitFor({ timeout: 30000 });
check(
  await drawer.getByText('Transaction ID').first().isVisible(),
  'the drawer shows the Transaction ID',
);
await page.screenshot({ path: path.join(OUT, '6-payment-drawer.png') });

if (FEE_BPS > 0n) await setPayoutFee(0n);
console.log('\nconsole errors:', consoleErrors.length ? consoleErrors : 'none');
if (consoleErrors.length) process.exitCode = 1;
await browser.close();
console.log(process.exitCode ? '\nACCEPTANCE FAILED' : '\nACCEPTANCE PASSED');
