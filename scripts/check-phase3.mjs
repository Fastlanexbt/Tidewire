/* global window, document, getComputedStyle */
// Phase 3 of the reskin, part 1 (needs `pnpm dev` on :3000, no sign-in): the five public content pages, the new footer and
// the hamburger menu, at 1280 / 768 / 375px: no horizontal overflow, no console errors, axe clean, the footer layout
// (3 columns, 2 across at 768, 1 at 375), a 65-character text column, and the menu used with the mouse and with the keyboard
// only. Screenshots go to docs/screenshots/reskin/phase3/. Part 2 (hover, focus, touch, reduced motion, the app fixes) is
// scripts/check-hover.mjs.
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import {
  axeViolations,
  BASE,
  hasHorizontalOverflow,
  launch,
  newContext,
  reporter,
  sleep,
  trackErrors,
} from './lib/browser-kit.mjs';

const OUT = path.resolve('docs/screenshots/reskin/phase3');
mkdirSync(OUT, { recursive: true });
const { step, check, state } = reporter();
const PAGES = ['/docs', '/evidence', '/security', '/privacy', '/terms'];
const SIZES = [
  ['1280', 1280, 900],
  ['768', 768, 1024],
  ['375', 375, 812],
];

const browser = await launch();

// ── The five pages and the footer ─────────────────────────────────────────────────────────────────────────
for (const [label, width, height] of SIZES) {
  step(`content pages and footer at ${label}px`);
  const context = await newContext(browser, { width, height });
  const page = await context.newPage();
  page.setDefaultTimeout(120000);
  const errors = trackErrors(page, label);
  for (const route of [...PAGES, '/']) {
    await page.goto(`${BASE}${route}`, { waitUntil: 'networkidle' });
    await sleep(route === '/' ? 1500 : 500);
    const name = route === '/' ? 'landing-footer' : route.slice(1);
    check(!(await hasHorizontalOverflow(page)), `${route}: no horizontal overflow`);
    const burgerShown = await page.evaluate(() => {
      const b = document.querySelector('.tw-burger');
      return !!b && b.getBoundingClientRect().width > 0;
    });
    check(
      burgerShown === width < 768,
      `${route}: the hamburger shows only below 768px (shown: ${burgerShown})`,
    );
    const violations = await axeViolations(page);
    check(
      violations.length === 0,
      `${route}: axe clean ${JSON.stringify(violations).slice(0, 300)}`,
    );

    if (route !== '/') {
      const h1s = await page.locator('h1').count();
      check(h1s === 1, `${route}: exactly one h1 (${h1s})`);
      const text = await page.evaluate(() => {
        const p = document.querySelector('.tw-prose p');
        const w = p ? p.getBoundingClientRect().width : 0;
        const probe = document.createElement('span');
        probe.style.cssText = `position:absolute;visibility:hidden;font:${getComputedStyle(p).font}`;
        probe.textContent = '0';
        document.body.append(probe);
        const ch = probe.getBoundingClientRect().width;
        probe.remove();
        return { w, chars: w / ch };
      });
      check(
        text.chars <= 80,
        `${route}: text column is about 65 characters or less (${Math.round(text.chars)} "0" widths wide)`,
      );
      await page.screenshot({ path: path.join(OUT, `${name}-${label}.png`), fullPage: true });
    }

    // The footer: columns, links, bottom bar.
    const footer = await page.evaluate(() => {
      const f = document.querySelector('footer.tw-footer');
      const heads = [...f.querySelectorAll('h2')].map((h) => {
        const r = h.getBoundingClientRect();
        return { text: h.textContent, x: Math.round(r.left), y: Math.round(r.top) };
      });
      const hrefs = [...f.querySelectorAll('a')].map((a) => a.getAttribute('href') ?? '');
      return {
        heads,
        hrefs,
        disclaimer: f.querySelector('[data-testid="non-custodial-disclaimer"]')?.textContent ?? '',
        text: f.textContent,
      };
    });
    if (route === '/' || route === '/docs') {
      const [a, b, c] = footer.heads;
      const across = a.y === b.y && b.y === c.y ? 3 : a.y === b.y ? 2 : 1;
      const want = width >= 1024 ? 3 : width >= 640 ? 2 : 1;
      check(across === want, `${route}: footer columns across = ${across} (want ${want})`);
      check(
        footer.heads.map((h) => h.text).join() === 'Product,Resources,Company',
        `${route}: footer headings`,
      );
      check(
        footer.hrefs.every((h) => h.trim() !== '' && h !== '#'),
        `${route}: no empty footer href`,
      );
      check(
        footer.text.includes('© 2026 Tidewire.') && footer.text.includes('Built on QIE'),
        `${route}: bottom bar`,
      );
      check(!footer.text.includes('GitHub'), `${route}: no GitHub icon while REPO_URL is empty`);
      check(
        footer.disclaimer.startsWith('Tidewire is non-custodial software.'),
        `${route}: disclaimer kept`,
      );
    }
    if (route === '/') {
      await page.locator('footer.tw-footer').scrollIntoViewIfNeeded();
      await sleep(400);
      await page
        .locator('footer.tw-footer')
        .screenshot({ path: path.join(OUT, `${name}-${label}.png`) });
    }
  }
  // /security#report scrolls to the report section.
  await page.goto(`${BASE}/security#report`, { waitUntil: 'networkidle' });
  await sleep(600);
  const top = await page.evaluate(
    () => document.getElementById('report')?.getBoundingClientRect().top ?? -1,
  );
  check(
    top >= 0 && top < 200,
    `/security#report: the report section is at the top of the screen (${Math.round(top)}px)`,
  );
  check(
    (await page.locator('#report ~ *').allInnerTexts())
      .join(' ')
      .includes('will be published on this page soon'),
    '/security#report: says the contact address will be published soon',
  );
  check(errors.length === 0, `no console errors at ${label} (${errors.slice(0, 2).join(' | ')})`);
  await context.close();
}

// ── The footer's "Report a problem" and section links work from another page ─────────────────────────────
step('footer links from a content page');
{
  const context = await newContext(browser, { width: 1280, height: 900 });
  const page = await context.newPage();
  page.setDefaultTimeout(120000);
  await page.goto(`${BASE}/docs`, { waitUntil: 'networkidle' });
  await page.locator('footer').getByRole('link', { name: 'FAQ' }).click();
  await page.waitForURL(/\/#faq$/);
  await sleep(1200);
  const faqTop = await page.evaluate(
    () => document.getElementById('faq')?.getBoundingClientRect().top ?? 9999,
  );
  check(
    faqTop < 400,
    `footer "FAQ" from /docs lands on the FAQ section (top ${Math.round(faqTop)}px)`,
  );
  await page.locator('footer').getByRole('link', { name: 'Report a problem' }).click();
  await page.waitForURL(/\/security#report$/);
  check(true, 'footer "Report a problem" opens /security#report while no address is set');
  await context.close();
}

// ── The hamburger menu ───────────────────────────────────────────────────────────────────────────────────
for (const [label, width, height] of [
  ['375', 375, 812],
  ['767', 767, 1024],
]) {
  step(`mobile menu at ${label}px`);
  const context = await newContext(browser, { width, height });
  const page = await context.newPage();
  page.setDefaultTimeout(120000);
  const errors = trackErrors(page, `menu ${label}`);
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await sleep(1500);
  const burger = page.getByRole('button', { name: 'Open menu' });
  check(await burger.isVisible(), 'a hamburger button replaces the word "Menu"');
  check((await burger.innerText()).trim() === '', 'the button shows no text, only the three lines');
  const box = await burger.boundingBox();
  check(
    box.width >= 44 && box.height >= 44,
    `the button is at least 44px (${box.width}x${box.height})`,
  );
  check(
    (await burger.getAttribute('aria-expanded')) === 'false',
    'aria-expanded is false when closed',
  );
  check(!(await page.locator('#nav-menu').count()), 'no panel in the page when closed');

  // Scroll down first: opening must not move the page.
  await page.evaluate(() => window.scrollTo({ top: 900, behavior: 'instant' }));
  await sleep(500);
  const before = await page.evaluate(() => window.scrollY);
  await burger.click();
  await sleep(350);
  const open = page.getByRole('button', { name: 'Close menu' });
  check(await open.isVisible(), 'the label changes to "Close menu"');
  check((await open.getAttribute('aria-expanded')) === 'true', 'aria-expanded is true when open');
  check(
    (await open.getAttribute('aria-controls')) === 'nav-menu',
    'aria-controls points at the panel',
  );
  check(await page.locator('#nav-menu').isVisible(), 'the panel is visible');
  check(
    (await page.evaluate(() => window.scrollY)) === before,
    'opening does not move the scroll position',
  );
  check(!(await hasHorizontalOverflow(page)), 'no horizontal overflow with the menu open');
  const panel = await page.evaluate(() => {
    const el = document.getElementById('nav-menu');
    const cs = getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    const pill = document.querySelector('.tw-nav-pill').getBoundingClientRect();
    const links = [...el.querySelectorAll('li a')].map((a) => ({
      text: a.textContent.trim(),
      href: a.getAttribute('href'),
      h: Math.round(a.getBoundingClientRect().height),
    }));
    const cta = [...el.querySelectorAll('a')].pop();
    const ctaRect = cta.getBoundingClientRect();
    const bars = [...document.querySelectorAll('.tw-burger-bars > span')].map((s) => ({
      opacity: getComputedStyle(s).opacity,
      transform: getComputedStyle(s).transform,
    }));
    return {
      radius: cs.borderTopLeftRadius,
      sheet: Math.round(rect.left) === 16 && Math.round(window.innerWidth - rect.right) === 16,
      gap: Math.round(rect.top - pill.bottom),
      portal: el.closest('.tw-nav') === null && el.style.position === 'fixed',
      belowPill: rect.top >= pill.bottom,
      inside: rect.left >= 0 && rect.right <= window.innerWidth,
      links,
      cta: {
        text: cta.textContent.trim(),
        w: Math.round(ctaRect.width),
        panelW: Math.round(rect.width),
      },
      focusInside: el.contains(document.activeElement),
      active: document.activeElement?.textContent?.trim(),
      bars,
    };
  });
  check(panel.portal, 'the panel is the shared overlay: a fixed portal outside the nav');
  check(panel.sheet, 'the panel is a sheet with 16px side margins');
  check(panel.gap === 8, `the panel opens 8px under the pill (${panel.gap}px)`);
  check(panel.belowPill && panel.inside, 'the panel sits under the pill and inside the screen');
  check(
    panel.links.map((l) => l.text).join('|') ===
      'The problem|How it works|Features|In practice|FAQ|Docs|Evidence',
    `the links are stacked in order: ${panel.links.map((l) => l.text).join(', ')}`,
  );
  check(
    panel.links.every((l) => l.h >= 44),
    `every link is at least 44px tall (${panel.links.map((l) => l.h)})`,
  );
  check(
    panel.cta.text === 'Get started' && panel.cta.w > panel.cta.panelW - 40,
    'a full-width primary "Get started"',
  );
  check(panel.focusInside, `focus moved into the panel (on "${panel.active}")`);
  check(
    panel.bars[1].opacity === '0' && panel.bars[0].transform !== 'none',
    'the three lines have become an X',
  );
  await page.screenshot({
    path: path.join(OUT, `menu-open-${label}.png`),
    clip: { x: 0, y: 0, width, height: 560 },
  });

  // Escape closes and returns focus to the button.
  await page.keyboard.press('Escape');
  await sleep(250);
  check(!(await page.locator('#nav-menu').count()), 'Escape closes the menu');
  check(
    await page.evaluate(() => document.activeElement?.getAttribute('aria-label') === 'Open menu'),
    'Escape returns focus to the button',
  );

  // Outside click closes.
  await burger.click();
  await sleep(300);
  await page.mouse.click(Math.round(width / 2), height - 40);
  await sleep(250);
  check(!(await page.locator('#nav-menu').count()), 'a click outside closes the menu');

  // Keyboard only: Enter on the button opens, Tab walks the links, Enter on a link closes and scrolls.
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await page.evaluate(() => document.querySelector('.tw-burger').focus());
  await page.keyboard.press('Enter');
  await sleep(300);
  check(
    await page.locator('#nav-menu').isVisible(),
    'keyboard: Enter on the button opens the menu',
  );
  const seen = [];
  for (let i = 0; i < 8; i += 1) {
    seen.push(await page.evaluate(() => document.activeElement?.textContent?.trim()));
    await page.keyboard.press('Tab');
  }
  check(
    seen.join('|') ===
      'The problem|How it works|Features|In practice|FAQ|Docs|Evidence|Get started',
    `keyboard: Tab walks every link in order, then the "Get started" button (${seen.join(', ')})`,
  );
  // Focus is trapped: Tab wraps inside the open panel instead of leaving it.
  await sleep(250);
  check(
    (await page.locator('#nav-menu').count()) === 1 &&
      (await page.evaluate(() =>
        document.getElementById('nav-menu').contains(document.activeElement),
      )),
    'keyboard: Tab wraps inside the open panel (focus is trapped)',
  );
  await page.keyboard.press('Escape');
  await sleep(250);
  check(!(await page.locator('#nav-menu').count()), 'keyboard: Escape closes it');
  await page.evaluate(() => document.querySelector('.tw-burger').focus());
  await page.keyboard.press('Space');
  await sleep(300);
  await page.keyboard.press('Tab'); // focus starts on "The problem"; one Tab reaches "How it works"
  await page.keyboard.press('Enter');
  await sleep(1500);
  check(!(await page.locator('#nav-menu').count()), 'a link click closes the menu');
  check(page.url().endsWith('#how-it-works'), `the link went to its section (${page.url()})`);

  // A route change closes it: open, go to Docs.
  await page.getByRole('button', { name: 'Open menu' }).click();
  await sleep(300);
  await page.locator('#nav-menu').getByRole('link', { name: 'Docs' }).click();
  await page.waitForURL(/\/docs$/);
  await page.waitForLoadState('networkidle');
  check(
    !(await page.locator('#nav-menu').count()),
    'moving to another page leaves the menu closed',
  );
  await page.getByRole('button', { name: 'Open menu' }).click();
  await sleep(300);
  const hrefs = await page
    .locator('#nav-menu li a')
    .evaluateAll((as) => as.map((a) => a.getAttribute('href')));
  check(
    hrefs.slice(0, 5).every((h) => h.startsWith('/#')),
    `on /docs the section links go home first (${hrefs.slice(0, 2)}...)`,
  );
  check(!(await hasHorizontalOverflow(page)), 'no horizontal overflow on /docs with the menu open');
  const violations = await axeViolations(page);
  check(
    violations.length === 0,
    `axe clean with the menu open ${JSON.stringify(violations).slice(0, 300)}`,
  );
  await page.screenshot({
    path: path.join(OUT, `menu-open-docs-${label}.png`),
    clip: { x: 0, y: 0, width, height: 560 },
  });
  check(errors.length === 0, `no console errors (${errors.slice(0, 2).join(' | ')})`);
  await context.close();
}

await browser.close();
console.log(state.failed ? '\nPHASE 3 PART 1: FAILED' : '\nPHASE 3 PART 1: ALL CHECKS PASSED');
