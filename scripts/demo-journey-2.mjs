// DEMO JOURNEY 2 (replay it for the demo video): a payment link, the payer holds only QIE, Pay with QIE, see it Paid.
//
//   pnpm chain:node ; pnpm contracts:deploy:local ; node scripts/mock-qiedex.mjs     (prints QIEDEX_API_URL and QIEDEX_ROUTER)
//   QIEDEX_API_URL=http://127.0.0.1:4010 QIEDEX_ROUTER=<printed> pnpm dev           (web + worker)
//   node scripts/demo-journey-2.mjs        (HEADED=1 SLOW_MO=120 DEMO_PAUSE=2500 to record; STOP_AT_WALLET=1 to stop before signing)
//
// LOCAL CHAIN ONLY. The QIEDEX here is the local mock pair; the payer is a Hardhat test account holding QIE and no QUSDC.
import path from 'node:path';
import { BASE, launch, newContext, reporter, signIn, trackErrors } from './lib/browser-kit.mjs';
import { ACCOUNTS, dollarsOf, narrator, newestUrl } from './lib/demo-kit.mjs';

const { check, step } = reporter();
const say = narrator('journey2').say;
const stamp = Date.now().toString().slice(-6);

const browser = await launch();
const owner = await (
  await newContext(browser, { width: 1280, height: 800, account: ACCOUNTS.merchant })
).newPage();
owner.setDefaultTimeout(120000);
const errors = trackErrors(owner, 'owner');

step('Journey 2: payment link, Pay with QIE, paid');
await signIn(owner);
await owner.goto(`${BASE}/app/links`, { waitUntil: 'networkidle' });
await say('The merchant opens Payment links', owner);
await owner.getByRole('button', { name: 'New payment link' }).first().click();
const dialog = owner.getByRole('dialog', { name: 'New payment link' });
await dialog.getByLabel('Title').fill(`Consulting hour ${stamp}`);
await dialog.getByLabel('Amount').fill('10.00');
await say('A payment link for 10.00 USD, single use', owner);
await dialog.getByRole('button', { name: 'Create link' }).click();
await owner.getByRole('dialog', { name: 'Your link is ready' }).waitFor();
await say('The link and its QR code are ready to share', owner);
await owner.getByRole('button', { name: 'Done' }).click();
const link = await newestUrl(owner, 'link');
check(/\/p\//.test(link), `the payment link: ${link}`);

const payer = await (
  await newContext(browser, { width: 1280, height: 900, account: ACCOUNTS.payerWithOnlyQie })
).newPage();
payer.setDefaultTimeout(120000);
const payerErrors = trackErrors(payer, 'payer');
check((await dollarsOf(ACCOUNTS.payerWithOnlyQie)) === 0n, 'the payer holds no QUSDC (only QIE)');
await payer.goto(link, { waitUntil: 'networkidle' });
await say('The payer opens the link', payer);
await payer.getByRole('button', { name: 'Connect QIE Wallet' }).click();
await payer.getByTestId('pay-with-qie-swap').waitFor();
await say(
  'Short of QUSDC but holding QIE: the Pay with QIE offer shows the quote, the price impact and the minimum received',
  payer,
);
check(
  await payer.getByRole('button', { name: 'Pay 10.00 USD' }).isDisabled(),
  'Pay is held back until the payer has the dollars',
);

if (process.env.STOP_AT_WALLET === '1') {
  console.log('\nSTOPPED at the wallet confirmation (STOP_AT_WALLET=1). Nothing was signed.');
  await browser.close();
  process.exit(0);
}

await payer.getByTestId('pay-with-qie-swap').click();
await payer.getByText('Swapped.').waitFor({ timeout: 180000 });
await say('Step 1 done: exactly the missing dollars were bought with QIE', payer);
check(
  (await dollarsOf(ACCOUNTS.payerWithOnlyQie)) === 10_000_000n,
  'the payer now holds exactly 10.00',
);

await payer.getByRole('button', { name: 'Pay 10.00 USD' }).click();
await payer.getByText('Payment received.').waitFor({ timeout: 180000 });
await say('Step 2 done: payment received. The merchant got exact dollars', payer);

await owner.goto(`${BASE}/app/links`, { waitUntil: 'networkidle' });
await say('The link now shows Paid in the merchant app', owner);
check(await owner.getByText('Paid', { exact: true }).first().isVisible(), 'the link shows Paid');

check(
  errors.length === 0 && payerErrors.length === 0,
  `no console errors ${[...errors, ...payerErrors].join(' | ')}`,
);
await browser.close();
console.log(
  process.exitCode
    ? '\nJOURNEY 2 FAILED'
    : `\nJOURNEY 2 PASSED (screenshots in ${path.resolve('docs/screenshots/reskin/demo')})`,
);
