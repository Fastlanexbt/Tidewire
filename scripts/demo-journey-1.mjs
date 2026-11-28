// DEMO JOURNEY 1 (replay it for the demo video): create an invoice, open the public link, pay it in QUSDC, see it Paid.
//
//   pnpm chain:node ; pnpm contracts:deploy:local ; pnpm dev            (web + worker, seeded dev database)
//   node scripts/demo-journey-1.mjs                                     (headless, fast)
//   HEADED=1 SLOW_MO=120 DEMO_PAUSE=2500 node scripts/demo-journey-1.mjs   (for recording)
//   STOP_AT_WALLET=1 node scripts/demo-journey-1.mjs                    (stops where a real wallet would ask to confirm)
//
// LOCAL CHAIN ONLY. The payer is a Hardhat test account with test dollars (mQUSDC); nothing here touches mainnet.
import path from 'node:path';
import {
  BASE,
  launch,
  newContext,
  reporter,
  signIn,
  sleep,
  trackErrors,
} from './lib/browser-kit.mjs';
import { ACCOUNTS, dollarsOf, mintTestDollars, narrator, newestUrl } from './lib/demo-kit.mjs';

const { check, step } = reporter();
const say = narrator('journey1').say;
const stamp = Date.now().toString().slice(-6);
const AMOUNT = '25.00';

const browser = await launch();
const owner = await (
  await newContext(browser, { width: 1280, height: 800, account: ACCOUNTS.merchant })
).newPage();
owner.setDefaultTimeout(120000);
const errors = trackErrors(owner, 'owner');

step('Journey 1: invoice, public link, pay in QUSDC, paid');
await signIn(owner);
await say('The merchant opens Invoices and creates a new one', owner);

await owner.goto(`${BASE}/app/invoices/new`, { waitUntil: 'networkidle' });
await owner.getByLabel('Bill to').selectOption({ label: 'New customer…' });
await owner.getByLabel('Customer name').fill(`Demo Customer ${stamp}`);
await owner.getByLabel('Email', { exact: true }).fill(`demo-${stamp}@example.test`);
await owner.getByLabel('Description (line 1)').fill('Brand design, November');
await owner.getByLabel('Unit price (USD)').fill(AMOUNT);
await say(`A live preview shows the invoice as the customer will see it (${AMOUNT} USD)`, owner);
await owner.getByRole('button', { name: 'Create and send' }).click();
await owner.waitForURL(/\/app\/invoices$/);
await say('The invoice is created and sent: it appears in the list as Sent', owner);

const link = await newestUrl(owner, 'invoice');
check(/\/i\//.test(link), `the public payment link: ${link}`);

// The customer: a different wallet that holds test dollars.
await mintTestDollars(ACCOUNTS.payerWithDollars, 100);
const customer = await (
  await newContext(browser, { width: 1280, height: 800, account: ACCOUNTS.payerWithDollars })
).newPage();
customer.setDefaultTimeout(120000);
const customerErrors = trackErrors(customer, 'customer');
await customer.goto(link, { waitUntil: 'networkidle' });
await say(
  'The customer opens the link: the invoice, the amount and the pay card. No account needed',
  customer,
);

await customer.getByRole('button', { name: 'Connect QIE Wallet' }).click();
const payButton = customer.getByRole('button', { name: `Pay ${AMOUNT} USD` });
await payButton.waitFor();
await say(
  'The wallet is connected. The confirmation panel lists the recipient, the token, the amount and the checks',
  customer,
);
check(
  await customer.getByTestId('confirmation-panel').isVisible(),
  'the confirmation panel is shown before signing',
);
check(
  /4 of 4 checks passed/i.test(await customer.getByTestId('confirmation-panel').innerText()),
  'all four checks pass',
);

if (process.env.STOP_AT_WALLET === '1') {
  console.log('\nSTOPPED at the wallet confirmation (STOP_AT_WALLET=1). The payment was not sent.');
  await browser.close();
  process.exit(0);
}

const before = await dollarsOf(ACCOUNTS.payerWithDollars);
await payButton.click();
await customer.getByText('Payment received.').waitFor({ timeout: 180000 });
await say('Payment received: the page confirms it once QIE has confirmed the payment', customer);
const after = await dollarsOf(ACCOUNTS.payerWithDollars);
check(before - after === 25_000_000n, 'the customer paid exactly 25.00');

await customer.getByRole('link', { name: 'View your receipt' }).click();
await customer.waitForURL(/\/r\//);
await say(
  'The receipt: the exact fee, the Transaction ID and a link to the QIE explorer',
  customer,
);

await owner.goto(`${BASE}/app/invoices`, { waitUntil: 'networkidle' });
await sleep(1500);
await say('Back in the merchant app the invoice is now Paid', owner);
check(await owner.getByText('Paid', { exact: true }).first().isVisible(), 'the invoice shows Paid');
await owner.goto(`${BASE}/app`, { waitUntil: 'networkidle' });
await say('The dashboard counts the payment', owner);

check(
  errors.length === 0 && customerErrors.length === 0,
  `no console errors ${[...errors, ...customerErrors].join(' | ')}`,
);
await browser.close();
console.log(
  process.exitCode
    ? '\nJOURNEY 1 FAILED'
    : `\nJOURNEY 1 PASSED (screenshots in ${path.resolve('docs/screenshots/reskin/demo')})`,
);
