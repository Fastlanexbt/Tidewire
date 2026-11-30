/* global window, document, MutationObserver */
// REAL-BROWSER CHECK of the ONE wallet connection (useWalletConnection) and the automatic network switch. LOCAL STACK ONLY (chain:node,
// contracts:deploy:local, `pnpm --filter @tidewire/web dev` with its output in DEV_LOG for the email code). The injected wallet is the
// test wallet of scripts/lib/browser-kit.mjs (Hardhat #1), announced as QIE Wallet, which here can START ON ANOTHER NETWORK.
//
//   DEV_LOG=<dev server output file> WIDTH=375 node scripts/check-connection.mjs      (also run it with WIDTH=1280)
//
//   A. a wallet on the wrong network, which accepts the switch: connecting asks it ONCE (wallet_switchEthereumChain), the chip, the
//      balance card, Send, Receive and Swap all agree it is connected, and no screen says "Connect a wallet".
//   B. a reload: the connection is restored, and "Connect a wallet" never flashes (a watcher records any frame that shows it).
//   C. a wallet on the wrong network that REFUSES: every screen says "Switch to <network>" (never "Connect a wallet"), the banner shows,
//      pressing the button asks again and a refusal is answered in words.
import { readFileSync } from 'node:fs';
import { BASE, launch, newContext, reporter, sleep, trackErrors } from './lib/browser-kit.mjs';

const LOG = process.env.DEV_LOG;
if (!LOG)
  throw new Error('Set DEV_LOG to the dev server output file (the sign-in code is printed there).');
const WALLET = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8'; // Hardhat #1
const WIDTH = Number(process.env.WIDTH ?? 375);
const stamp = Date.now().toString(36);
const { check, step } = reporter();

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

const FLASH = /Connect( a)? wallet/i;
const mainText = async (page) => (await page.locator('main').innerText()).replace(/\s+/g, ' ');
const calls = (page, method) =>
  page.evaluate((m) => (window.__walletCalls ?? []).filter((c) => c === m).length, method);

/** Records, on every DOM change, whether a visible "Connect (a) wallet" text appeared (the flash a reload must not show). */
async function watchForFlash(context) {
  await context.addInitScript((source) => {
    window.__flash = [];
    const re = new RegExp(source, 'i');
    const look = () => {
      const t = document.body ? document.body.innerText : '';
      if (re.test(t) && window.__flash.length < 5) window.__flash.push(t.slice(0, 80));
    };
    new MutationObserver(look).observe(document, {
      subtree: true,
      childList: true,
      characterData: true,
    });
  }, FLASH.source);
}

async function signUp(page, email) {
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
  await page.getByRole('radio', { name: /Individual/ }).click();
  await page.getByLabel('Your name').fill('Conn Person');
  await page.getByText('Available').waitFor({ timeout: 60000 });
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.waitForURL((u) => u.pathname === '/home', { timeout: 120000 });
  await page.waitForLoadState('networkidle');
}

const connectFromChip = async (page) => {
  await page.getByRole('button', { name: /connect a wallet/ }).click();
  await page.locator('[role="dialog"].tw-menu').getByRole('button', { name: 'QIE Wallet' }).click();
};

const browser = await launch();

async function scenario(name, wallet, run) {
  step(name);
  const context = await newContext(browser, { width: WIDTH, height: 800, account: WALLET, wallet });
  context.setDefaultTimeout(120000);
  context.setDefaultNavigationTimeout(120000);
  await context.setExtraHTTPHeaders({
    'x-forwarded-for': `198.51.100.${((parseInt(stamp, 36) + name.length) % 200) + 20}`,
  });
  await watchForFlash(context);
  const page = await context.newPage();
  const errors = trackErrors(page, name);
  try {
    await signUp(page, `${stamp}${name.slice(0, 1).toLowerCase()}conn@example.com`);
    await run(page);
  } finally {
    check(
      errors.length === 0,
      `${name}: no console or page errors (${errors.slice(0, 2).join(' | ')})`,
    );
    await context.close();
  }
}

await scenario(
  'A: wrong network, the wallet accepts the switch',
  { startChain: '0x1' },
  async (page) => {
    // A skeleton shows for a moment while the page checks for a remembered wallet; then, with none, the card offers the prompt.
    await page
      .waitForFunction(
        () => /Connect( a)? wallet/i.test(document.querySelector('main')?.innerText ?? ''),
        undefined,
        { timeout: 30000 },
      )
      .catch(() => undefined);
    const before = await mainText(page);
    check(FLASH.test(before), 'before connecting: the card offers "Connect a wallet"');
    await connectFromChip(page);
    await page
      .getByRole('button', { name: new RegExp(`^${WALLET.slice(0, 6)}`, 'i') })
      .waitFor({ timeout: 60000 });
    // the guard asks once the wallet is connected; the wallet moves and wagmi sees chainChanged; then the balances load
    await page.waitForFunction(
      () =>
        /QIE\s*10,000\.00/.test(
          document.querySelector('main')?.innerText.replace(/\s+/g, ' ') ?? '',
        ),
      undefined,
      { timeout: 60000 },
    );
    check(
      (await calls(page, 'wallet_switchEthereumChain')) === 1,
      'the wallet was asked to switch exactly ONCE (no double prompt)',
    );
    check(
      (await page.getByTestId('network-banner').count()) === 0,
      'the wrong-network banner is gone',
    );
    const text = await page
      .locator('main')
      .innerText()
      .then((t) => t.replace(/\s+/g, ' '));
    check(!FLASH.test(await mainText(page)), 'connected: no "Connect a wallet" on /home');
    check(
      /0x7099…79C8/.test(await mainText(page)),
      `the card shows the shortened address (${text.slice(0, 100)})`,
    );
    check(
      (await page.getByRole('button', { name: 'Copy wallet address' }).count()) > 0,
      'the card has a copy-address button',
    );
    check(
      (await page.getByRole('button', { name: 'Refresh balance' }).count()) > 0,
      'the card has a refresh button',
    );
    check(
      !/Switch to/.test(await mainText(page)),
      'on the right network there is no switch button',
    );

    for (const href of ['/send/handle', '/receive/deposit', '/swap']) {
      await page.evaluate((h) => window.next.router.push(h), href);
      await page.waitForURL((u) => u.pathname === href, { timeout: 60000 });
      await page.waitForLoadState('networkidle');
      await sleep(1500);
      check(
        !FLASH.test(await mainText(page)),
        `${href}: no "Connect a wallet" for a connected wallet`,
      );
    }

    step('B: reload: the connection is restored and "Connect a wallet" never flashes');
    await page.evaluate(() => (window.__flash = []));
    await page.goto(`${BASE}/home`, { waitUntil: 'domcontentloaded' });
    await page
      .getByRole('button', { name: new RegExp(`^${WALLET.slice(0, 6)}`, 'i') })
      .waitFor({ timeout: 60000 });
    await page.waitForFunction(
      () =>
        /QIE\s*10,000\.00/.test(
          document.querySelector('main')?.innerText.replace(/\s+/g, ' ') ?? '',
        ),
      undefined,
      { timeout: 40000 },
    );
    const flashes = await page.evaluate(() => window.__flash);
    check(
      flashes.length === 0,
      `no frame showed "Connect a wallet" while the wallet was restored (${flashes.join(' | ')})`,
    );
    check(
      (await calls(page, 'wallet_switchEthereumChain')) === 0,
      'a wallet already on the right network is not asked again after a reload',
    );
  },
);

await scenario(
  'C: wrong network, the wallet refuses',
  { startChain: '0x1', rejectSwitch: true },
  async (page) => {
    await connectFromChip(page);
    await page
      .getByRole('button', { name: new RegExp(`^${WALLET.slice(0, 6)}`, 'i') })
      .waitFor({ timeout: 60000 });
    await page.getByTestId('network-banner').waitFor({ timeout: 30000 });
    check(
      (await calls(page, 'wallet_switchEthereumChain')) === 1,
      'the wallet was asked once on its own and said no',
    );
    const banner = (await page.getByTestId('network-banner').innerText()).replace(/\s+/g, ' ');
    check(
      /another network/.test(banner) && /Switch to/.test(banner),
      `the banner says so and offers the switch (${banner.slice(0, 120)})`,
    );
    check(
      /cancelled the network switch/.test(banner),
      'the refusal is answered in words, not an error code',
    );
    const home = await mainText(page);
    check(!FLASH.test(home), 'on the wrong network /home does NOT say "Connect a wallet"');
    check(
      /Switch to/.test(home),
      `the balance card offers "Switch to <network>" (${home.slice(0, 140)})`,
    );
    check(/not on /.test(home), 'the address line no longer claims the right network');

    await page.evaluate((h) => window.next.router.push(h), '/send/handle');
    await page.waitForURL((u) => u.pathname === '/send/handle');
    await page.waitForLoadState('networkidle');
    await sleep(1500);
    const send = await mainText(page);
    check(
      !FLASH.test(send) && /Switch to/.test(send),
      '/send/handle: "Switch to <network>", never "Connect a wallet"',
    );

    await page.evaluate((h) => window.next.router.push(h), '/swap');
    await page.waitForURL((u) => u.pathname === '/swap');
    await page.waitForLoadState('networkidle');
    await sleep(1500);
    const swap = await mainText(page);
    check(
      !FLASH.test(swap) && /Switch to/.test(swap),
      '/swap: "Switch to <network>", never "Connect a wallet"',
    );

    const before = await calls(page, 'wallet_switchEthereumChain');
    await page
      .getByRole('button', { name: /^Switch to / })
      .first()
      .click();
    await sleep(1500);
    check(
      (await calls(page, 'wallet_switchEthereumChain')) === before + 1,
      'pressing "Switch to <network>" asks the wallet again',
    );
  },
);

await browser.close();
