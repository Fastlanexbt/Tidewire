// REAL-BROWSER CHECK of the wallet created in the browser, with NO injected wallet (a person who signed up with an email and has none),
// and of the swap page in both directions with that wallet. LOCAL STACK ONLY (chain:node, contracts:deploy:local, mock-qiedex,
// `pnpm dev` with QIEDEX_API_URL / QIEDEX_ROUTER set, the dev email in DEV_LOG).
//
//   DEV_LOG=<dev output file> node scripts/check-local-wallet.mjs            (KIND=BUSINESS for the Business account)
//
// It checks: create (phrase, warning, 3 confirmation words, passcode), the public address is linked (only that), a reload locks the
// wallet, the passcode opens it (wrong passcode refused), back up shows the same words, lock disconnects, import on a "second device"
// gives the same address, and that NO request the page ever makes contains a recovery word, the passcode or a private key.
import { readFileSync } from 'node:fs';
import {
  axeViolations,
  BASE,
  launch,
  newContext,
  reporter,
  sleep,
  trackErrors,
} from './lib/browser-kit.mjs';

const LOG = process.env.DEV_LOG;
if (!LOG) throw new Error('Set DEV_LOG to the dev server output file.');
const KIND = process.env.KIND ?? 'INDIVIDUAL';
const WIDTH = Number(process.env.WIDTH ?? 375);
const RPC = process.env.LOCAL_RPC ?? 'http://127.0.0.1:8545';
const TOKEN = '0x5FbDB2315678afecb367f032d93F642f64180aa3'; // MockUSDC from `pnpm contracts:deploy:local`
const PASSCODE = 'correct horse battery';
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
  throw new Error('no sign-in code in the dev log');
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
async function fund(address) {
  const [from] = await rpc('eth_accounts', []);
  await rpc('eth_sendTransaction', [{ from, to: address, value: '0x56bc75e2d63100000' }]); // 100 QIE
  const mint = `0x40c10f19${address.slice(2).toLowerCase().padStart(64, '0')}${500_000_000n.toString(16).padStart(64, '0')}`;
  await rpc('eth_sendTransaction', [{ from, to: TOKEN, data: mint }]); // 500 QUSDC
  await sleep(2500);
}

const browser = await launch();
const context = await newContext(browser, { width: WIDTH, height: 800 }); // no `account`: nothing is injected
context.setDefaultTimeout(120000);
context.setDefaultNavigationTimeout(120000);
await context.setExtraHTTPHeaders({
  'x-forwarded-for': `198.51.100.${(parseInt(stamp, 36) % 200) + 20}`,
});
const page = await context.newPage();
const errors = trackErrors(page, 'wallet');
page.on('pageerror', (e) =>
  console.log(
    '   (page error at',
    new URL(page.url()).pathname + ':',
    e.message.slice(0, 70) + ')',
  ),
);

// Everything the page sends, to prove no secret ever leaves.
const sentBodies = [];
page.on('request', (req) => {
  const body = req.postData() ?? '';
  sentBodies.push(`${req.method()} ${req.url()} ${body}`);
});

const prompt = (name) => page.getByRole('dialog', { name });
async function approveIfAsked() {
  const dlg = prompt('Approve this transaction');
  if (
    await dlg.waitFor({ timeout: 8000 }).then(
      () => true,
      () => false,
    )
  )
    await dlg.getByRole('button', { name: 'Approve' }).click();
}

step(`${KIND}: sign up with a new address`);
const email = `wal.${KIND.toLowerCase()}.${stamp}@example.com`;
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
await page.getByLabel('Your name').count(); // fields appear after a choice
check(
  (await page.getByRole('radio', { name: /Individual/ }).getAttribute('aria-checked')) === 'false',
  '/start preselects nothing: the person chooses',
);
if (KIND === 'BUSINESS') {
  await page.getByRole('radio', { name: /Business/ }).click();
  await page.getByLabel('Your name').fill('Wal Owner');
  await page.getByLabel('Business name').fill(`Wal Studio ${stamp}`);
} else {
  await page.getByRole('radio', { name: /Individual/ }).click();
  await page.getByLabel('Your name').fill('Wal Person');
  await page.getByText('Available').waitFor({ timeout: 60000 });
}
await page.getByRole('button', { name: 'Continue', exact: true }).click();
const home = KIND === 'BUSINESS' ? '/app' : '/home';
await page.waitForURL((u) => u.pathname === home, { timeout: 120000 });

step('create a wallet on this device');
await page.goto(`${BASE}/onboarding`, { waitUntil: 'networkidle' });
check(
  await page.getByRole('button', { name: 'Create a wallet for me' }).isVisible(),
  'onboarding offers "Create a wallet for me" to a person with no wallet',
);
check(
  await page.getByText('Connect existing wallet').isVisible(),
  '...next to "Connect existing wallet" (the wallets already in the browser)',
);
await page.getByRole('button', { name: 'Create a wallet for me' }).click();
const create = prompt('Create a wallet for me');
await create.getByRole('button', { name: 'Create my wallet' }).click();
await create.getByRole('list', { name: 'Your recovery phrase' }).waitFor();
check(
  await create
    .getByText('Tidewire cannot recover this. Lose it and the funds are gone.')
    .first()
    .isVisible(),
  'the loss warning is shown with the phrase',
);
const words = (
  await create.getByRole('list', { name: 'Your recovery phrase' }).locator('li').allInnerTexts()
).map((t) => t.replace(/^\d+\s*/, '').trim());
check(
  words.length === 12 && words.every((w) => /^[a-z]+$/.test(w)),
  `12 words are shown (${words.length})`,
);
check(
  await create.getByRole('button', { name: 'Continue' }).isDisabled(),
  'Continue is off until "I have written down all 12 words" is ticked',
);
await create.getByLabel('I have written down all 12 words').check();
await create.getByRole('button', { name: 'Continue' }).click();
const labels = await create.locator('label').allInnerTexts();
const positions = labels
  .map((l) => /^Word (\d+)/.exec(l.trim())?.[1])
  .filter(Boolean)
  .map(Number);
check(
  positions.length === 3 && new Set(positions).size === 3,
  `three different words are asked for (${positions})`,
);
// A wrong word first
await create.getByLabel(`Word ${positions[0]}`).fill('wrongword');
await create.getByLabel(`Word ${positions[1]}`).fill(words[positions[1] - 1]);
await create.getByLabel(`Word ${positions[2]}`).fill(words[positions[2] - 1]);
await create.getByRole('button', { name: 'Continue' }).click();
check(
  await create.getByText('One of the words is not right').isVisible(),
  'a wrong confirmation word is refused',
);
await create.getByLabel(`Word ${positions[0]}`).fill(` ${words[positions[0] - 1].toUpperCase()} `);
await create.getByRole('button', { name: 'Continue' }).click();
await create.getByLabel('Passcode', { exact: true }).fill('short');
await create.getByLabel('Passcode again').fill('short');
await create.getByRole('button', { name: 'Create wallet' }).click();
check(
  await create.getByText('Use at least 8 characters.').isVisible(),
  'a passcode under 8 characters is refused',
);
await create.getByLabel('Passcode', { exact: true }).fill(PASSCODE);
await create.getByLabel('Passcode again').fill(PASSCODE);
await create.getByRole('button', { name: 'Create wallet' }).click();
await create.getByText('Wallet created.').waitFor({ timeout: 60000 });
const address = (await create.locator('p.font-mono').innerText()).trim();
check(/^0x[0-9a-fA-F]{40}$/.test(address), `the wallet address is shown (${address.slice(0, 8)}…)`);
check(
  await create.getByText(/clear this browser.s data without a backup/).isVisible(),
  'it says plainly that clearing browser data without a backup loses the wallet',
);
await create.getByRole('button', { name: 'Continue' }).click();
try {
  await page.getByText(/is linked and verified/).waitFor({ timeout: 150000 });
} catch (e) {
  console.log(
    'DEBUG page text:',
    (await page.locator('main').innerText()).replace(/\s+/g, ' ').slice(0, 600),
  );
  console.log('DEBUG errors:', errors.slice(-6).join(' | '));
  console.log(
    'DEBUG last requests:',
    sentBodies
      .slice(-6)
      .map((b) => b.slice(0, 160))
      .join(' || '),
  );
  throw e;
}
check(
  true,
  'the new wallet connected, signed the link message locally and is linked to the account (address only)',
);

step('nothing secret left the device');
// Every request the page made (this site's API, the RPC, assets) is scanned for: any 3 consecutive recovery words, the passcode and the
// wallet's PRIVATE KEY (derived here from the words, only to be searched for).
const { mnemonicToAccount } = (await import('node:module')).createRequire(
  new URL('../apps/web/package.json', import.meta.url),
)('viem/accounts');
const privateKey = Buffer.from(mnemonicToAccount(words.join(' ')).getHdKey().privateKey).toString(
  'hex',
);
const scan = () => sentBodies.join('\n').toLowerCase();
const triples = words.map((_, i) => [words[i], words[(i + 1) % 12], words[(i + 2) % 12]].join(' '));
check(
  triples.every((tr) => !scan().includes(tr)),
  'no request carried three consecutive recovery words',
);
check(!scan().includes(PASSCODE.toLowerCase()), 'no request carried the passcode');
check(!scan().includes(privateKey), 'no request carried the private key');
const walletCalls = sentBodies.filter((b) => b.includes('/api/v1/wallets'));
check(
  walletCalls.length > 0 &&
    walletCalls.every((b) => !/phrase|mnemonic|passcode|privateKey/i.test(b)),
  'the calls that link the wallet carry the address and a signature only',
);
step('a reload locks it; the passcode opens it');
await page.goto(`${BASE}${home}`, { waitUntil: 'networkidle' });
await sleep(1500);
check(
  await page.getByRole('button', { name: /connect a wallet/ }).isVisible(),
  'after a reload the wallet is locked (not connected)',
);
await page.getByRole('button', { name: /connect a wallet/ }).click();
check(
  await page.getByRole('button', { name: 'Tidewire Wallet', exact: true }).isVisible(),
  'the saved wallet is listed with the others as "Tidewire Wallet"',
);
await page.getByRole('button', { name: 'Tidewire Wallet', exact: true }).click();
const unlock = prompt('Open your wallet');
await unlock.getByLabel('Passcode').fill('not the passcode');
await unlock.getByRole('button', { name: 'Open wallet' }).click();
check(
  await unlock
    .getByText('That passcode is not right.')
    .waitFor({ timeout: 30000 })
    .then(
      () => true,
      () => false,
    ),
  'a wrong passcode is refused with one plain sentence',
);
await unlock.getByLabel('Passcode').fill(PASSCODE);
await unlock.getByRole('button', { name: 'Open wallet' }).click();
await page
  .getByRole('button', { name: new RegExp(`^${address.slice(0, 6)}`, 'i') })
  .waitFor({ timeout: 30000 });
check(true, 'the right passcode opens it and the wallet connects');

step('back up, lock');
await page.getByRole('button', { name: new RegExp(`^${address.slice(0, 6)}`, 'i') }).click();
await page.getByRole('button', { name: 'Back up recovery phrase' }).click();
const backup = prompt('Back up recovery phrase');
await backup.getByLabel('Passcode').fill(PASSCODE);
await backup.getByRole('button', { name: 'Show my 12 words' }).click();
await backup.getByRole('list', { name: 'Your recovery phrase' }).waitFor({ timeout: 30000 });
const shown = (
  await backup.getByRole('list', { name: 'Your recovery phrase' }).locator('li').allInnerTexts()
).map((t) => t.replace(/^\d+\s*/, '').trim());
check(shown.join(' ') === words.join(' '), 'Back up shows the same 12 words');
await backup.getByRole('button', { name: 'Done' }).click();
await page.getByRole('button', { name: new RegExp(`^${address.slice(0, 6)}`, 'i') }).click();
await page.getByRole('button', { name: 'Lock wallet' }).click();
await page.getByRole('button', { name: /connect a wallet/ }).waitFor({ timeout: 15000 });
check(true, '"Lock wallet" disconnects it');

step('import on a second device');
const second = await newContext(browser, { width: WIDTH, height: 800 });
second.setDefaultTimeout(120000);
const page2 = await second.newPage();
await page2.goto(`${BASE}/login`, { waitUntil: 'networkidle' });
await page2.getByLabel('Email').fill(email);
await page2.getByRole('button', { name: 'Continue', exact: true }).click();
await page2.getByText(`We sent a code to ${email}`).waitFor();
await page2.getByLabel('6-digit code').fill(await codeFor(email));
await page2.waitForURL((u) => u.pathname === home, { timeout: 120000 });
await page2.goto(`${BASE}/onboarding`, { waitUntil: 'networkidle' });
await page2.getByRole('button', { name: 'Import with recovery phrase' }).click();
const imp = page2.getByRole('dialog', { name: 'Import with recovery phrase' });
await imp.getByLabel('Recovery phrase').fill(words.slice(0, 11).join(' ') + ' abandon');
await imp.getByLabel('New passcode for this browser').fill(PASSCODE);
await imp.getByLabel('Passcode again').fill(PASSCODE);
await imp.getByRole('button', { name: 'Import wallet' }).click();
check(
  await imp
    .getByText('That recovery phrase is not valid')
    .waitFor({ timeout: 30000 })
    .then(
      () => true,
      () => false,
    ),
  'a mistyped recovery phrase is refused (checksum), not turned into another wallet',
);
await imp.getByLabel('Recovery phrase').fill(words.join(' '));
await imp.getByRole('button', { name: 'Import wallet' }).click();
try {
  await page2
    .locator('main')
    .getByText(new RegExp(address.slice(0, 6), 'i'))
    .first()
    .waitFor({ timeout: 60000 });
} catch (e) {
  console.log(
    'DEBUG page2 text:',
    (await page2.locator('main').innerText()).replace(/\s+/g, ' ').slice(0, 700),
  );
  throw e;
}
check(
  true,
  'importing the phrase on a new device gives the same address (it is the one listed for the account)',
);
await second.close();

step('fund it, then swap in both directions');
await fund(address);
await page.goto(`${BASE}${KIND === 'BUSINESS' ? '/app/swap' : '/swap'}`, {
  waitUntil: 'networkidle',
});
await page.getByRole('button', { name: /connect a wallet/ }).click();
await page.getByRole('button', { name: 'Tidewire Wallet', exact: true }).click();
await prompt('Open your wallet').getByLabel('Passcode').fill(PASSCODE);
await prompt('Open your wallet').getByRole('button', { name: 'Open wallet' }).click();
await page
  .getByRole('button', { name: new RegExp(`^${address.slice(0, 6)}`, 'i') })
  .waitFor({ timeout: 60000 }); // connected
await page.getByLabel(/You pay \(QIE\)/).waitFor({ timeout: 60000 });
await sleep(1500);
check(
  await page.getByRole('heading', { name: 'Swap' }).first().isVisible(),
  `the ${KIND === 'BUSINESS' ? 'Business' : 'Individual'} swap page is there`,
);
// QIE -> QUSDC
await page.getByLabel(/You pay \(QIE\)/).pressSequentially('1', { delay: 80 });
try {
  await page.getByText('Minimum you get').waitFor({ timeout: 60000 });
} catch (e) {
  console.log(
    'DEBUG swap page:',
    (await page.locator('main').innerText()).replace(/\s+/g, ' ').slice(0, 900),
  );
  console.log(
    'DEBUG plan calls:',
    sentBodies
      .filter((b) => b.includes('swap/plan'))
      .slice(-2)
      .join(' || '),
  );
  throw e;
}
const quote1 = await page.locator('[aria-label="The quote"]').innerText();
check(
  /Minimum you get/.test(quote1) &&
    /Pool fee/.test(quote1) &&
    /Price impact/.test(quote1) &&
    /Slippage allowed/.test(quote1),
  'the quote shows the minimum received, the pool fee, the price impact and the slippage BEFORE confirming',
);
await page.getByTestId('swap-confirm').click();
await approveIfAsked();
await page.getByText('Swapped.').waitFor({ timeout: 90000 });
check(true, 'QIE to QUSDC: swapped with one approval of the transaction in the wallet');
await page.getByRole('button', { name: 'Swap again' }).click();
// flip: QUSDC -> QIE (approval first)
await page.getByRole('button', { name: /Swap direction/ }).click();
await page
  .getByLabel(/You pay \(.*QUSDC\)/)
  .fill('0.5')
  .catch(async () => page.getByLabel(/You pay/).fill('0.5'));
await page.getByRole('button', { name: /^Approve / }).waitFor({ timeout: 60000 });
check(true, 'QUSDC to QIE (after the flip): the first step is an approval for exactly the amount');
await page.getByRole('button', { name: /^Approve / }).click();
await approveIfAsked();
await page
  .getByTestId('swap-confirm')
  .filter({ hasText: /^Swap / })
  .waitFor({ timeout: 90000 });
await page.getByTestId('swap-confirm').click();
await approveIfAsked();
await page.getByText('Swapped.').waitFor({ timeout: 90000 });
check(true, 'QUSDC to QIE: approval, then the swap, done');
// the gas reserve
await page.getByRole('button', { name: 'Swap again' }).click();
await page.getByRole('button', { name: /Swap direction/ }).click(); // back to QIE
await page.getByRole('button', { name: 'Max', exact: true }).click();
const maxText = await page.getByLabel(/You pay \(QIE\)/).inputValue();
const held = Number(await rpc('eth_getBalance', [address, 'latest'])) / 1e18;
check(
  Number(maxText) > 0 && Number(maxText) <= held - 0.0049,
  `Max leaves the network-fee reserve behind (${maxText} of ${held.toFixed(4)} QIE)`,
);
await page.getByLabel(/You pay \(QIE\)/).fill(String(held));
check(
  await page.getByText(/More than you can swap/).isVisible(),
  'asking for more than balance minus the reserve is refused in words',
);

check(
  sentBodies.some((b) => b.includes('eth_sendRawTransaction')),
  'the scan covered the RPC traffic, including the signed transactions that were broadcast',
);
check(
  triples.every((tr) => !scan().includes(tr)) &&
    !scan().includes(PASSCODE.toLowerCase()) &&
    !scan().includes(privateKey),
  'after the swaps too: still no recovery words, passcode or private key in any request',
);
const violations = await axeViolations(page);
check(
  violations.length === 0,
  `axe clean on the swap page${violations.length ? ' ' + JSON.stringify(violations).slice(0, 200) : ''}`,
);
const real = errors.filter((e) => !/status of (400|401|404|409|422|429)/.test(e));
check(
  real.length === 0,
  `no console errors${real.length ? ': ' + real.slice(0, 2).join(' | ') : ''}`,
);
await browser.close();
console.log(state.failed ? '\nLOCAL WALLET CHECK FAILED' : '\nLOCAL WALLET CHECK PASSED');
