/* global window, document -- used inside page.addInitScript() / page.evaluate(), which run in the browser */
// M8b acceptance (Pay with QIE), driven through the REAL checkout UI against the LOCAL chain and the LOCAL mock QIEDEX:
//   a payer with QIE but too little QUSDC is offered "Pay with QIE" in the checkout slot, sees the quote, price impact and
//   minimum received, swaps for EXACTLY the shortfall, then pays normally; a big invoice (> 3% price impact) is refused with
//   "pay in QUSDC"; a payer with enough QUSDC sees no offer; a payer without enough QIE is told so; no QIE Pass badge anywhere.
//
//   pnpm chain:node                                  (terminal 1)
//   pnpm contracts:deploy:local                      (once)
//   node scripts/mock-qiedex.mjs                     (terminal 2: prints QIEDEX_API_URL and QIEDEX_ROUTER)
//   QIEDEX_API_URL=http://127.0.0.1:4010 QIEDEX_ROUTER=<printed router> pnpm dev     (terminal 3: web + worker; dev DB seeded)
//   node scripts/acceptance-m8b.mjs                  (terminal 4)
//
// The "wallets" are TEST-ONLY EIP-6963 providers injected by this script (never shipped in the app) that forward to the
// Hardhat node. The seeded owner receives at Hardhat #1. Payers: #5 (QIE only), #6 (has QUSDC), #7 (QIE only, big invoice),
// #8 (almost no QIE). Nothing here touches mainnet.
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
const DEX = process.env.QIEDEX_API_URL ?? 'http://127.0.0.1:4010';
const RPC = 'http://127.0.0.1:8545';
const OUT = path.resolve('docs/screenshots/m8b');
mkdirSync(OUT, { recursive: true });

const DEPLOYER_KEY = '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80';
const MERCHANT = getAddress('0x70997970C51812dc3A010C7d01b50e0d17dc79C8'); // Hardhat #1
const PAYER_QIE_ONLY = getAddress('0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc'); // #5
const PAYER_RICH = getAddress('0x976EA74026E726554dB657fA54763abd0C3a0aa9'); // #6
const PAYER_BIG = getAddress('0x14dC79964da2C08b23698B3D3cc7Ca32193d9955'); // #7
const PAYER_POOR_QIE = getAddress('0x23618e81E3f5cdF7f54C3d65f7FBc0aBf5B21E8f'); // #8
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
const qusdcOf = (a) =>
  publicClient.readContract({
    address: TOKEN,
    abi: erc20Abi,
    functionName: 'balanceOf',
    args: [a],
  });
const qieOf = (a) => publicClient.getBalance({ address: a });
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
const disp = (u) => {
  const s = u.toString().padStart(7, '0');
  const whole = s.slice(0, -6).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${whole}.${s.slice(-6).replace(/0+$/, '').padEnd(2, '0')}`;
};
const qieNum = (wei) => Number(wei) / 1e18;
const stamp = Date.now().toString().slice(-6);

step('The mock QIEDEX is up and the payers are set up');
const health = await fetch(`${DEX}/health`)
  .then((r) => r.json())
  .catch(() => null);
check(health?.ok === true && health?.mock === true, `the mock QIEDEX answers on ${DEX}`);
check(
  getAddress(health?.token ?? TOKEN) === TOKEN,
  'the mock pool is for the local mQUSDC (the token the app settles in)',
);
// Hardhat is restarted between runs, but be safe: nobody but #6 holds mQUSDC, and #8 is nearly out of QIE.
for (const who of [PAYER_QIE_ONLY, PAYER_BIG, PAYER_POOR_QIE]) {
  const have = await qusdcOf(who);
  check(have === 0n, `${who.slice(0, 8)}… holds no mQUSDC (${disp(have)})`);
}
await publicClient.waitForTransactionReceipt({
  hash: await deployer.writeContract({
    address: TOKEN,
    abi: mintAbi,
    functionName: 'mint',
    args: [PAYER_RICH, parseUnits('100', 6)],
  }),
});
await rpc('hardhat_setBalance', [PAYER_POOR_QIE, '0xDE0B6B3A7640000']); // 1 QIE
const FEE_BPS = BigInt(
  await publicClient.readContract({
    address: ROUTER,
    abi: feeAbi,
    functionName: 'collectionFeeBps',
  }),
);
console.log(
  `   collection fee ${FEE_BPS} bps; QIE-only payer has ${qieNum(await qieOf(PAYER_QIE_ONLY)).toFixed(2)} QIE, rich payer ${disp(await qusdcOf(PAYER_RICH))} mQUSDC, poor-QIE payer ${qieNum(await qieOf(PAYER_POOR_QIE)).toFixed(2)} QIE`,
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
  page.setDefaultTimeout(90000);
  track(page, label);
  await page.exposeFunction('__tidewireRpc', (method, params) => rpc(method, params));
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
const slotText = async (page) =>
  (await page.locator('[data-slot="pay-with-qie"]').innerText()).replace(/\s+/g, ' ');

async function connect(page, link, amountText) {
  await page.goto(link, { waitUntil: 'networkidle' });
  const connectButton = page.getByRole('button', { name: 'Connect QIE Wallet' });
  await connectButton.waitFor({ timeout: 60000 });
  await connectButton.click();
  const pay = page.getByRole('button', { name: `Pay ${amountText} USD` });
  await pay.waitFor({ timeout: 60000 });
  return pay;
}

// ── the merchant creates the payment links through the real app ─────────────────────────────────────
const owner = await newPage(MERCHANT, { width: 1280, height: 900 }, 'owner');
step('Sign in as the seeded owner and create four payment links');
await owner.goto(`${BASE}/login`, { waitUntil: 'networkidle' });
await owner.getByLabel('Email').fill('owner@tidewire.test');
await owner.getByLabel('Password').fill('Password123!');
await owner.getByRole('button', { name: 'Sign in', exact: true }).click();
await owner.waitForURL(/\/app/, { timeout: 90000 });
const makeLink = async (title, amount) => {
  const res = await owner.evaluate(
    async ([t, a]) => {
      const r = await fetch('/api/v1/links', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'idempotency-key': crypto.randomUUID() },
        body: JSON.stringify({ title: t, amount: a }),
      });
      return { status: r.status, json: await r.json().catch(() => null) };
    },
    [title, amount],
  );
  check(res.status === 201, `link "${title}" created (${res.status})`);
  return res.json.url;
};
const linkA = await makeLink(`Pay with QIE, 10 (${stamp})`, '10.00');
const linkB = await makeLink(`Pay with QIE, 40 (${stamp})`, '40.00');
const linkC = await makeLink(`Pay with QUSDC in hand (${stamp})`, '10.00');
const linkD = await makeLink(`Pay with QIE, little QIE (${stamp})`, '10.00');

// ── the endpoint ────────────────────────────────────────────────────────────────────────────────────
step('The server endpoint: validated, and the token, router and recipient are fixed by Tidewire');
const swapApi = (q) => fetch(`${BASE}/api/v1/public/swap/pay-with-qie?${q}`);
check((await swapApi('')).status === 422, 'no parameters: 422');
check(
  (await swapApi(`amountOut=abc&from=${PAYER_QIE_ONLY}`)).status === 422,
  'a non-numeric amount: 422',
);
const okPlan = await (await swapApi(`amountOut=5000000&from=${PAYER_QIE_ONLY}`)).json();
check(okPlan.available === true, `5.00 is offered (impact ${okPlan.priceImpactBps} bps)`);
check(
  getAddress(okPlan.tx?.to ?? ROUTER) === getAddress(health.router),
  'the swap goes to the QIEDEX router the server is configured with',
);
check(
  okPlan.tx?.chainId === 31337 && BigInt(okPlan.tx.valueWei) >= BigInt(okPlan.amountInWei),
  'on the right chain; the value covers the quote and is capped at the maximum',
);
check(
  BigInt(okPlan.tx.valueWei) === BigInt(okPlan.maxAmountInWei),
  'the most QIE that can be spent is exactly what was shown',
);
const big = await (await swapApi(`amountOut=300000000&from=${PAYER_QIE_ONLY}`)).json();
check(
  big.available === false && big.reason === 'price_impact',
  `300.00 is refused for price impact: "${big.message}"`,
);

// ── 1. short of QUSDC, enough QIE ───────────────────────────────────────────────────────────────────
step('1. A payer with QIE but no QUSDC: offered Pay with QIE at 390px, swaps exactly, then pays');
const phone = await newPage(PAYER_QIE_ONLY, { width: 390, height: 844 }, 'qie-only');
const payA = await connect(phone, linkA, '10.00');
check(await payA.isDisabled(), 'the Pay button is disabled while the payer is short of QUSDC');
await phone.getByRole('button', { name: /^Swap QIE for 10\.00/ }).waitFor({ timeout: 60000 });
let slot = await slotText(phone);
console.log(`   slot: ${slot}`);
check(/Pay with QIE/.test(slot), 'the Pay with QIE offer is in the checkout slot');
check(/You receive exactly 10\.00 \w+/.test(slot), 'it says the payer receives exactly 10.00');
check(/You spend about [\d.,]+ QIE/.test(slot), 'it shows what the payer will spend');
check(/At most [\d.,]+ QIE/.test(slot), 'it shows the most that can be spent');
check(/Minimum received 10\.00/.test(slot), 'it shows the minimum received');
check(/Price impact [\d.]+%/.test(slot), 'it shows the price impact');
check(/Pool fee and impact [\d.]+%/.test(slot), 'it shows the total cost');
check(await noOverflow(phone), 'no horizontal overflow at 390px');
check(!/Verified with QIE Pass/.test(await bodyText(phone)), 'no QIE Pass badge');
await axeScan(phone, 'the checkout with the Pay with QIE offer');
await shot(phone, '1-offer-390.png', true);

const spendShown = Number(slot.match(/You spend about ([\d.,]+) QIE/)[1].replace(/,/g, ''));
const maxShown = Number(slot.match(/At most ([\d.,]+) QIE/)[1].replace(/,/g, ''));
const qieBefore = await qieOf(PAYER_QIE_ONLY);
const merchantBefore = await qusdcOf(MERCHANT);
await phone.getByTestId('pay-with-qie-swap').click();
try {
  await phone.getByText('Swapped.').waitFor({ timeout: 120000 });
} catch (error) {
  await shot(phone, 'failure-swap.png', true);
  console.log('   screen text:', (await bodyText(phone)).slice(0, 900));
  throw error;
}
const qieSpent = qieNum(qieBefore - (await qieOf(PAYER_QIE_ONLY)));
console.log(
  `   shown: about ${spendShown} QIE, at most ${maxShown} QIE; actually left the wallet (swap + network fee): ${qieSpent.toFixed(4)} QIE`,
);
check(qieSpent <= maxShown + 0.01, 'the payer never spent more than the "at most" figure');
check(Math.abs(qieSpent - spendShown) < 0.01, 'the QIE spent matches the quote');
check(
  (await qusdcOf(PAYER_QIE_ONLY)) === 10_000_000n,
  `the payer now holds EXACTLY 10.00 mQUSDC (${disp(await qusdcOf(PAYER_QIE_ONLY))})`,
);
await shot(phone, '2-swapped-390.png', true);
check(
  await phone
    .getByRole('button', { name: 'Pay 10.00 USD' })
    .isEnabled({ timeout: 30000 })
    .catch(() => false),
  'the Pay button is enabled after the swap',
);
await phone.getByRole('button', { name: 'Pay 10.00 USD' }).click();
await phone.getByText('Payment received.').waitFor({ timeout: 150000 });
const fee = (10_000_000n * FEE_BPS) / 10_000n;
check(
  (await qusdcOf(PAYER_QIE_ONLY)) === 0n,
  'the payer paid exactly 10.00 and has nothing left over',
);
// The merchant's wallet may also receive other test payments; wait for the transfer itself.
const merchantAfter = await qusdcOf(MERCHANT);
check(
  merchantAfter - merchantBefore === 10_000_000n - fee,
  `the merchant received 10.00 less the ${FEE_BPS} bps collection fee (${disp(merchantAfter - merchantBefore)})`,
);
await shot(phone, '3-paid-390.png', true);

// ── 2. an amount above 3% impact ────────────────────────────────────────────────────────────────────
step('2. A 40.00 invoice is above 3% price impact: "pay in QUSDC for amounts this size", no swap');
const bigPhone = await newPage(PAYER_BIG, { width: 390, height: 844 }, 'big');
const payB = await connect(bigPhone, linkB, '40.00');
await bigPhone
  .locator('[data-slot="pay-with-qie"]')
  .getByText(/Pay in QUSDC for amounts this size/)
  .waitFor({ timeout: 60000 });
slot = await slotText(bigPhone);
console.log(`   slot: ${slot}`);
check(/up to about \$\d+/.test(slot), 'the message says how much does work right now');
check((await bigPhone.getByTestId('pay-with-qie-swap').count()) === 0, 'there is no swap button');
check(await payB.isDisabled(), 'Pay stays disabled: the payer does not have the QUSDC');
check((await qusdcOf(PAYER_BIG)) === 0n, 'nothing was swapped');
await axeScan(bigPhone, 'the checkout with the blocked message');
await shot(bigPhone, '4-blocked-390.png', true);

// ── 3. enough QUSDC ─────────────────────────────────────────────────────────────────────────────────
step('3. A payer who already has enough QUSDC sees no Pay with QIE at all');
const richPhone = await newPage(PAYER_RICH, { width: 390, height: 844 }, 'rich');
const payC = await connect(richPhone, linkC, '10.00');
await richPhone.waitForTimeout(2500);
check(await payC.isEnabled(), 'Pay is enabled');
check(!/Pay with QIE/.test(await bodyText(richPhone)), 'no Pay with QIE offer');
check((await slotText(richPhone)) === '', 'the slot is empty');
await shot(richPhone, '5-enough-qusdc-390.png', true);

// ── 4. not enough QIE ───────────────────────────────────────────────────────────────────────────────
step('4. A payer with too little QIE is told so, and is not offered a swap that would fail');
const poorPhone = await newPage(PAYER_POOR_QIE, { width: 390, height: 844 }, 'poor');
await connect(poorPhone, linkD, '10.00');
await poorPhone
  .locator('[data-slot="pay-with-qie"]')
  .getByText(/You do not have enough QIE for this swap/)
  .waitFor({ timeout: 60000 });
check((await poorPhone.getByTestId('pay-with-qie-swap').count()) === 0, 'there is no swap button');
check(
  (await poorPhone
    .getByRole('link', { name: /Get QIE or QUSDC on QIEDEX/ })
    .getAttribute('href')) === 'https://dex.qie.digital',
  'it points to QIEDEX to get QIE or QUSDC',
);
check(
  /This wallet holds [\d.,]+ QIE/.test(await slotText(poorPhone)),
  'it says how much QIE the wallet holds and how much the swap can use',
);
check(
  !/swap Tidewire does not accept|danger warning/.test(await bodyText(poorPhone)),
  'QIEDEX flagging the sender balance (INSUFFICIENT_BALANCE, danger) is NOT shown as a rejected swap',
);
await shot(poorPhone, '6-not-enough-qie-390.png', true);

// ── 5. the merchant's own receiving wallet ─────────────────────────────────────────────────────────
step('5. The merchant cannot pay from their own receiving wallet');
const selfPhone = await newPage(MERCHANT, { width: 390, height: 844 }, 'merchant-self');
const paySelf = await connect(selfPhone, linkC, '10.00');
await selfPhone.getByTestId('own-wallet-block').waitFor({ timeout: 60000 });
const selfText = await bodyText(selfPhone);
check(
  /This wallet is the one that receives this payment, so it cannot pay itself/.test(selfText),
  'a clear message says this wallet receives the payment and cannot pay itself',
);
check(/switch to a different account/.test(selfText), 'it says what to do');
check(await paySelf.isDisabled(), 'the Pay button is disabled');
check((await slotText(selfPhone)) === '', 'no Pay with QIE offer either');
check((await selfPhone.getByTestId('pay-with-qie-swap').count()) === 0, 'there is no swap button');
await axeScan(selfPhone, 'the checkout with the own-wallet message');
await shot(selfPhone, '7-own-wallet-390.png', true);

console.log('\nconsole errors:', consoleErrors.length ? consoleErrors : 'none');
if (consoleErrors.length) process.exitCode = 1;
await browser.close();
console.log(process.exitCode ? '\nACCEPTANCE FAILED' : '\nACCEPTANCE PASSED');
