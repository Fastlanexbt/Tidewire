/* global window, document, getComputedStyle */
// Real-browser check of the landing page (needs `pnpm dev` on :3000): responsive at 375, 768 and 1280, no horizontal
// overflow, no console errors, axe clean, the nav pill's highlight follows the section in view, the mobile menu opens,
// reduced motion shows everything. Screenshots go to docs/screenshots/reskin/.
import { mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const { chromium } = createRequire(path.resolve('package.json'))('playwright-core');
const axeSource = readFileSync(
  createRequire(path.resolve('package.json')).resolve('axe-core/axe.min.js'),
  'utf8',
);
const BASE = process.env.BASE_URL ?? 'http://localhost:3000';
const OUT = path.resolve('docs/screenshots/reskin');
mkdirSync(OUT, { recursive: true });

const check = (cond, msg) => {
  console.log(`   ${cond ? 'PASS' : 'FAIL'}  ${msg}`);
  if (!cond) process.exitCode = 1;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await chromium.launch({
  executablePath:
    process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
});

async function scrollThrough(page) {
  const height = await page.evaluate(() => document.documentElement.scrollHeight);
  for (let y = 0; y < height; y += 380) {
    await page.evaluate((top) => window.scrollTo({ top, behavior: 'instant' }), y);
    await sleep(90);
  }
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await sleep(1400);
}

for (const [label, width, height] of [
  ['1280', 1280, 900],
  ['768', 768, 1024],
  ['375', 375, 812],
  ['320', 320, 640],
]) {
  console.log(`\n== ${label}px`);
  const context = await browser.newContext({
    viewport: { width, height },
    ...(width < 600 ? { deviceScaleFactor: 2, isMobile: true, hasTouch: true } : {}),
  });
  const page = await context.newPage();
  page.setDefaultTimeout(120000);
  const errors = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 200)));
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message.slice(0, 200)}`));
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await sleep(1800); // the hero's load animation
  await page.screenshot({ path: path.join(OUT, `${label}-1-hero.png`) });

  check(
    await page.evaluate(
      (w) => document.documentElement.scrollWidth <= w + 1 && window.innerWidth <= w + 1,
      width,
    ),
    'no horizontal overflow',
  );
  const h1 = await page.evaluate(() => {
    const el = document.querySelector('h1');
    const cs = getComputedStyle(el);
    return {
      size: parseFloat(cs.fontSize),
      weight: cs.fontWeight,
      spacing: cs.letterSpacing,
      family: cs.fontFamily.slice(0, 40),
    };
  });
  console.log(
    `   hero headline: ${h1.size}px, weight ${h1.weight}, tracking ${h1.spacing}, ${h1.family}`,
  );
  if (width === 1280) check(Math.round(h1.size) === 84, 'the hero headline is 84px on desktop');
  if (width === 375)
    check(Math.round(h1.size) === 44, 'the hero headline scales down to 44px on a phone');
  check(h1.weight === '600', 'headline weight 600');
  const fonts = await page.evaluate(() => ({
    sans:
      getComputedStyle(document.body).fontFamily.includes('Inter Tight') ||
      getComputedStyle(document.body).fontFamily.includes('inter'),
    loaded: [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family),
  }));
  console.log(`   loaded fonts: ${[...new Set(fonts.loaded)].join(', ')}`);
  check(
    fonts.loaded.some((f) => /Inter Tight/i.test(f)),
    'Inter Tight is loaded',
  );
  check(
    fonts.loaded.some((f) => /IBM Plex Mono/i.test(f)),
    'IBM Plex Mono is loaded',
  );
  const photo = await page.evaluate(() => {
    const img = document.querySelector('.tw-hero-photo');
    if (!img) return null;
    const cs = getComputedStyle(img);
    return {
      loaded: img.complete && img.naturalWidth > 0,
      filter: cs.filter,
      position: cs.objectPosition,
      alt: img.getAttribute('alt'),
      hidden: img.getAttribute('aria-hidden'),
    };
  });
  check(photo?.loaded === true, `the hero photo loads (${photo?.filter})`);
  check(
    photo?.alt === '' && photo?.hidden === 'true',
    'the photo is decorative (alt="" and aria-hidden)',
  );

  await scrollThrough(page);
  const sections = [
    'problem',
    'solution',
    'how-it-works',
    'features',
    'individual',
    'control',
    'fees',
    'built-for',
    'built-on-qie',
    'faq',
  ];
  for (const id of sections) {
    const el = page.locator(`#${id}`);
    await el.scrollIntoViewIfNeeded();
    await sleep(900);
    // No section may be wider than the screen (a long contract address or a wide card would show up here).
    check(
      await el.evaluate((node, w) => node.scrollWidth <= w + 1, width),
      `#${id} fits the ${width}px screen`,
    );
    if (['problem', 'how-it-works', 'features', 'individual', 'faq'].includes(id) || width === 1280)
      await el.screenshot({
        path: path.join(
          OUT,
          `${label}-${String(sections.indexOf(id) + 2).padStart(2, '0')}-${id}.png`,
        ),
      });
  }
  // The full-length contract address and every card must wrap inside the screen, and the page must still not scroll sideways.
  check(
    await page.evaluate(() => {
      const proof = document.querySelector('[data-testid="live-proof"]');
      return !!proof && proof.scrollWidth <= proof.clientWidth + 1;
    }),
    'the live-proof card (the full contract address) wraps inside its card',
  );
  check(
    await page.evaluate((w) => document.documentElement.scrollWidth <= w + 1, width),
    'still no horizontal overflow after scrolling the whole page',
  );
  await page.evaluate(() =>
    window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }),
  );
  await sleep(1000);
  await page.screenshot({ path: path.join(OUT, `${label}-99-footer.png`) });

  const pending = await page.evaluate(
    () => document.querySelectorAll('[data-reveal="pending"]').length,
  );
  check(
    pending === 0,
    `every revealed element ended visible after scrolling (${pending} still hidden)`,
  );

  // the nav pill
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await sleep(500);
  if (width >= 768) {
    await page.locator('#how-it-works').scrollIntoViewIfNeeded();
    await page.evaluate(() => {
      const el = document.getElementById('how-it-works');
      window.scrollTo({
        top: el.getBoundingClientRect().top + window.scrollY - 160,
        behavior: 'instant',
      });
    });
    await sleep(900);
    const nav = await page.evaluate(() => {
      const cur = document.querySelector('.tw-nav-link[aria-current="location"]');
      const list = document.querySelector('.tw-nav-links');
      return {
        current: cur?.textContent ?? null,
        opacity: list?.style.getPropertyValue('--hl-o') ?? '',
      };
    });
    check(
      nav.current === 'How it works' && nav.opacity === '1',
      `the nav highlight follows the section in view (${nav.current})`,
    );
    const pill = await page.evaluate(() => {
      const cs = getComputedStyle(document.querySelector('.tw-nav-pill'));
      return {
        top: document.querySelector('.tw-nav').getBoundingClientRect().top,
        blur: cs.backdropFilter,
        radius: cs.borderRadius,
      };
    });
    check(
      Math.round(pill.top) === 16 && /blur\(16px\)/.test(pill.blur),
      `the nav is a fixed frosted pill 16px from the top (${pill.blur})`,
    );
    await page.screenshot({
      path: path.join(OUT, `${label}-nav-pill.png`),
      clip: { x: 0, y: 0, width, height: 120 },
    });
  } else {
    await page.getByRole('button', { name: 'Open menu' }).click();
    await sleep(300);
    check(await page.locator('#nav-menu').isVisible(), 'the mobile menu opens');
    await page.screenshot({
      path: path.join(OUT, `${label}-menu-open.png`),
      clip: { x: 0, y: 0, width, height: 420 },
    });
    await page.keyboard.press('Escape');
    await sleep(200);
    check(
      !(await page
        .locator('#nav-menu')
        .isVisible()
        .catch(() => false)),
      'Escape closes the menu',
    );
  }

  // accessibility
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
  check(found.length === 0, `axe is clean (${found.length} violations)`);
  check(errors.length === 0, `no console errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
  await context.close();
}

console.log('\n== reduced motion');
const rm = await browser.newContext({
  viewport: { width: 1280, height: 900 },
  reducedMotion: 'reduce',
});
const rmPage = await rm.newPage();
await rmPage.goto(BASE, { waitUntil: 'networkidle' });
await sleep(800);
const rmState = await rmPage.evaluate(() => ({
  pending: document.querySelectorAll('[data-reveal="pending"]').length,
  unrevealed: [...document.querySelectorAll('[data-reveal]')].filter(
    (e) => e.getAttribute('data-reveal') !== 'in',
  ).length,
  dashAnim: getComputedStyle(document.querySelector('.tw-dash')).animationName,
  heroOpacity: getComputedStyle(document.querySelector('.tw-rise')).opacity,
}));
check(
  rmState.pending === 0 && rmState.unrevealed === 0,
  'with reduced motion every element is revealed at once',
);
check(rmState.dashAnim === 'none', 'diagram animations are off');
check(rmState.heroOpacity === '1', 'the hero lines are visible without their animation');
await rm.close();

await browser.close();
console.log(process.exitCode ? '\nLANDING CHECK FAILED' : '\nLANDING CHECK PASSED');
