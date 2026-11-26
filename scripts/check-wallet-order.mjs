// Real-browser check of the /login wallet list (needs `pnpm dev` on :3000): QIE Wallet must be listed FIRST, even when it
// only exposes window.qie and does not announce itself. Test-only injected providers; nothing is signed.
import { createRequire } from 'node:module';
import path from 'node:path';
const { chromium } = createRequire(path.resolve('package.json'))('playwright-core');
const BASE = 'http://localhost:3000';

const rabby = `
  const rabbyProvider = { isRabby: true, async request() { return []; }, on() {}, removeListener() {} };
  const rabbyDetail = Object.freeze({ info: { uuid: '11111111-1111-4111-8111-111111111111', name: 'Rabby Wallet', icon: 'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22/%3E', rdns: 'io.rabby' }, provider: rabbyProvider });
  const announceRabby = () => window.dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail: rabbyDetail }));
  window.addEventListener('eip6963:requestProvider', announceRabby); announceRabby();
`;
const qieNoAnnounce = `window.qie = { async request() { return []; }, on() {}, removeListener() {} };`;
const qieAnnounces = `
  const qieProvider = { async request() { return []; }, on() {}, removeListener() {} };
  const qieDetail = Object.freeze({ info: { uuid: '22222222-2222-4222-8222-222222222222', name: 'QIE Wallet', icon: 'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22/%3E', rdns: 'me.qiewallet' }, provider: qieProvider });
  const announceQie = () => window.dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail: qieDetail }));
  window.addEventListener('eip6963:requestProvider', announceQie); announceQie();
`;

const browser = await chromium.launch({
  executablePath:
    process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
});
async function walletButtons(label, script, { late = false } = {}) {
  const page = await (await browser.newContext()).newPage();
  page.setDefaultTimeout(90000);
  await page.addInitScript(script);
  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' });
  await page
    .getByRole('button', { name: /^Continue with / })
    .first()
    .waitFor({ timeout: 60000 })
    .catch(() => {});
  if (late) await page.waitForTimeout(1500);
  await page.waitForTimeout(1500); // the bridge steps in after a short grace period
  const names = await page.getByRole('button', { name: /^Continue with / }).allInnerTexts();
  console.log(`${label}: ${JSON.stringify(names)}`);
  await page.close();
  return names;
}
const ok = (c, m) => {
  console.log(`  ${c ? 'PASS' : 'FAIL'}  ${m}`);
  if (!c) process.exitCode = 1;
};

let n = await walletButtons(
  'Rabby announces; QIE Wallet has only window.qie (the reported case)',
  rabby + qieNoAnnounce,
);
ok(
  n[0] === 'Continue with QIE Wallet' && n.includes('Continue with Rabby Wallet') && n.length === 2,
  'QIE Wallet is listed first, Rabby after it, nothing duplicated',
);

n = await walletButtons('Both announce (normal case)', rabby + qieAnnounces);
ok(n[0] === 'Continue with QIE Wallet' && n.length === 2, 'QIE Wallet first, listed once');

n = await walletButtons(
  'QIE Wallet injects window.qie LATE (after load)',
  rabby + `setTimeout(() => { ${qieNoAnnounce} }, 1200);`,
  { late: true },
);
ok(
  n[0] === 'Continue with QIE Wallet' && n.length === 2,
  'a late window.qie is still found and listed first',
);

n = await walletButtons('Only Rabby installed (no QIE Wallet)', rabby);
ok(
  n.length === 1 && n[0] === 'Continue with Rabby Wallet',
  'no phantom QIE Wallet entry is invented',
);
await browser.close();
