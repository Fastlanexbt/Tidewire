/* global document, getComputedStyle -- used inside page.evaluate(), which runs in the browser */
// Browser checks for the UI (M4; M14-lite extends them): axe accessibility, keyboard navigation and screenshots.
//
//   pnpm check:a11y [baseUrl]        defaults to http://localhost:3000, needs `pnpm --filter @tidewire/web dev` running
//
// It drives the installed Chrome (or Edge) through playwright-core, so no browser is downloaded. The dev-only
// /app/_design route is only served by `next dev`, which is why this runs against the dev server.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { chromium } from 'playwright-core';

const require = createRequire(import.meta.url);
const axeSource = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const base = (process.argv[2] ?? 'http://localhost:3000').replace(/\/$/, '');
const outDir = path.resolve('docs/screenshots/m4');
mkdirSync(outDir, { recursive: true });

const CHROME_PATHS = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
];
const executablePath = process.env.CHROME_PATH ?? CHROME_PATHS.find((p) => existsSync(p));

const results = { axe: [], keyboard: [], failures: [] };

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
      nodes: v.nodes
        .slice(0, 4)
        .map((n) => ({ target: n.target.join(' '), summary: n.failureSummary })),
    }));
  });
  const serious = found.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  results.axe.push({ page: name, total: found.length, serious: serious.length, violations: found });
  console.log(
    `axe  ${name.padEnd(34)} violations: ${found.length}  serious/critical: ${serious.length}`,
  );
  for (const v of found) {
    console.log(`       - [${v.impact}] ${v.id}: ${v.help}`);
    for (const n of v.nodes) console.log(`           ${n.target}`);
  }
  if (serious.length > 0) results.failures.push(`axe: ${name} has serious/critical violations`);
}

/** The accessible name of the focused element, for the keyboard trace. */
const focusLabel = (page) =>
  page.evaluate(() => {
    const el = document.activeElement;
    if (!el || el === document.body) return '(body)';
    const name =
      el.getAttribute('aria-label') ||
      (el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 40) ||
      el.tagName;
    return `${el.tagName.toLowerCase()}: ${name}`;
  });

const hasFocusRing = (page) =>
  page.evaluate(() => {
    const el = document.activeElement;
    if (!el || el === document.body) return false;
    const s = getComputedStyle(el);
    return s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 2;
  });

async function keyboardChecks(page) {
  await page.goto(`${base}/app/_design`, { waitUntil: 'networkidle' });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.evaluate(() => document.body.focus());
  const trace = [];
  for (let i = 0; i < 14; i++) {
    await page.keyboard.press('Tab');
    trace.push({ label: await focusLabel(page), ring: await hasFocusRing(page) });
  }
  results.keyboard.push({ step: 'Tab order through the shell', trace });
  console.log('keyboard: first 14 Tab stops on /app/_design');
  trace.forEach((t, i) =>
    console.log(`   ${String(i + 1).padStart(2)}. ${t.label}${t.ring ? '' : '   (NO FOCUS RING)'}`),
  );
  const labels = trace.map((t) => t.label).join(' | ');
  for (const expected of [
    'Skip to content',
    'Overview',
    'Payments',
    'Batch payouts',
    'Recipients',
    'Invoices',
    'Payment links',
  ]) {
    if (!labels.includes(expected))
      results.failures.push(`keyboard: Tab never reached "${expected}"`);
  }
  if (trace.some((t) => !t.ring))
    results.failures.push('keyboard: a focused element had no visible focus ring');

  // The organization switcher opens with Enter and closes with Escape, returning focus to its button.
  const org = page.getByRole('button', { name: /switch organization/i });
  await org.focus();
  await page.keyboard.press('Enter');
  const opened = await org.getAttribute('aria-expanded');
  await page.keyboard.press('Escape');
  const closed = await org.getAttribute('aria-expanded');
  const refocused = await page.evaluate(() => document.activeElement?.textContent ?? '');
  const ok = opened === 'true' && closed === 'false' && /switch organization/i.test(refocused);
  console.log(
    `keyboard: org switcher Enter opens (${opened}), Escape closes (${closed}), focus returns: ${ok}`,
  );
  if (!ok) results.failures.push('keyboard: org switcher open/close/focus-return failed');

  // A table row opens the detail drawer with Enter; Escape closes it and focus returns to the row button.
  const row = page.getByRole('button', { name: 'Sample recipient A' });
  await row.focus();
  await page.keyboard.press('Enter');
  const drawer = page.getByRole('dialog', { name: 'Sample recipient A' });
  const drawerOpen = await drawer.isVisible();
  await page.keyboard.press('Escape');
  const drawerClosed = !(await drawer.isVisible());
  const back = await page.evaluate(() => document.activeElement?.textContent?.trim() ?? '');
  const drawerOk = drawerOpen && drawerClosed && back === 'Sample recipient A';
  console.log(
    `keyboard: row Enter opens drawer (${drawerOpen}), Escape closes (${drawerClosed}), focus returns to row: ${back === 'Sample recipient A'}`,
  );
  if (!drawerOk) results.failures.push('keyboard: detail drawer open/close/focus-return failed');
}

const browser = await chromium.launch({ executablePath, headless: true });
const context = await browser.newContext({
  bypassCSP: true,
  viewport: { width: 1280, height: 900 },
});
const page = await context.newPage();
const consoleErrors = [];
page.on('console', (m) => m.type() === 'error' && consoleErrors.push(m.text()));
page.on('response', (r) => r.status() >= 400 && consoleErrors.push(r.status() + ' ' + r.url()));

const shots = [
  ['landing', '/', { width: 1280, height: 900 }, true],
  ['landing-mobile', '/', { width: 390, height: 844 }, true],
  ['design-showcase', '/app/_design', { width: 1280, height: 900 }, true],
  ['design-showcase-mobile', '/app/_design', { width: 390, height: 844 }, false],
  ['login', '/login', { width: 1280, height: 800 }, false],
  ['register', '/register', { width: 1280, height: 800 }, false],
];
for (const [name, route, viewport, full] of shots) {
  await page.setViewportSize(viewport);
  await page.goto(`${base}${route}`, { waitUntil: 'networkidle' });
  await page.screenshot({ path: path.join(outDir, `${name}.png`), fullPage: full });
  if (!name.endsWith('mobile') || name === 'landing-mobile')
    await axeScan(page, `${route} (${viewport.width}px)`);
  console.log(`shot ${name}.png`);
}
await keyboardChecks(page);
await browser.close();

if (consoleErrors.length) {
  console.log(`console errors (${consoleErrors.length}):`);
  consoleErrors.slice(0, 10).forEach((e) => console.log('   ' + e.slice(0, 1800)));
}
writeFileSync(path.join(outDir, 'checks.json'), JSON.stringify(results, null, 2));
if (results.failures.length) {
  console.log('\nFAILED:\n' + results.failures.map((f) => ' - ' + f).join('\n'));
  process.exit(1);
}
console.log('\nAll browser checks passed.');
