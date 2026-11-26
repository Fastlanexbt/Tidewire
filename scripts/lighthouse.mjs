// Lighthouse scores for a page, against a PRODUCTION build (M4 acceptance: landing >= 90 in every category).
//
//   pnpm --filter @tidewire/web build && pnpm --filter @tidewire/web start      (in one terminal)
//   pnpm check:lighthouse [url] [--mobile]                                       (in another)
//
// Uses the installed Chrome/Edge through playwright-core (opened with a debugging port that Lighthouse attaches to),
// so no browser is downloaded. Desktop settings by default (the landing is judged on both with --mobile).
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import lighthouse, { desktopConfig } from 'lighthouse';
import { chromium } from 'playwright-core';

const args = process.argv.slice(2);
const mobile = args.includes('--mobile');
const url = args.find((a) => !a.startsWith('--')) ?? 'http://localhost:3000/';
const MIN = 90;

const executablePath =
  process.env.CHROME_PATH ??
  [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  ].find((p) => existsSync(p));

const port = 9333;
const browser = await chromium.launch({
  executablePath,
  headless: true,
  args: [`--remote-debugging-port=${port}`],
});

try {
  const result = await lighthouse(
    url,
    {
      port,
      output: 'json',
      logLevel: 'error',
      onlyCategories: ['performance', 'accessibility', 'best-practices', 'seo'],
    },
    mobile ? undefined : desktopConfig,
  );
  const lhr = result.lhr;
  const scores = Object.fromEntries(
    Object.entries(lhr.categories).map(([id, c]) => [id, Math.round((c.score ?? 0) * 100)]),
  );
  const metric = (id) => lhr.audits[id]?.displayValue ?? 'n/a';
  console.log(
    `Lighthouse ${mobile ? 'mobile' : 'desktop'} ${url} (Lighthouse ${lhr.lighthouseVersion})`,
  );
  for (const [id, score] of Object.entries(scores)) {
    console.log(`  ${id.padEnd(15)} ${score}${score >= MIN ? '' : '   <-- below 90'}`);
  }
  console.log(
    `  FCP ${metric('first-contentful-paint')} | LCP ${metric('largest-contentful-paint')} | TBT ${metric('total-blocking-time')} | CLS ${metric('cumulative-layout-shift')}`,
  );
  const failing = Object.values(lhr.audits).filter(
    (a) =>
      a.score !== null &&
      a.score < 0.9 &&
      a.scoreDisplayMode !== 'informative' &&
      a.scoreDisplayMode !== 'notApplicable',
  );
  for (const a of failing) console.log(`  - ${a.id}: ${a.title} (${a.displayValue ?? a.score})`);

  const dir = path.resolve('docs/screenshots/m4');
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    path.join(dir, `lighthouse-${mobile ? 'mobile' : 'desktop'}.json`),
    JSON.stringify({ url, form: mobile ? 'mobile' : 'desktop', scores }, null, 2),
  );
  if (Object.values(scores).some((s) => s < MIN)) process.exitCode = 1;
} finally {
  await browser.close();
}
