/* global window, document, getComputedStyle, matchMedia */
// Phase 3 of the reskin, part 2 (needs `pnpm dev` on :3000 and the seeded dev DB): every hover effect has a measured
// result, every hover has a :focus-visible twin, touch screens keep no hover state, reduced motion removes the movement,
// and the two small app fixes (no "Send payment" button on the Send payment page; the user menu closes on Escape, on an
// outside click and on a route change, and stays on screen above the page at 375px).
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import {
  axeViolations,
  BASE,
  hasHorizontalOverflow,
  launch,
  newContext,
  reporter,
  signIn,
  sleep,
} from './lib/browser-kit.mjs';

const OUT = path.resolve('docs/screenshots/reskin/phase3');
mkdirSync(OUT, { recursive: true });
const { step, check, state } = reporter();
const browser = await launch();

/** The computed value of a property (or a pseudo element's) for the first element matching `selector`. */
const style = (page, selector, prop, pseudo = null, nth = 0) =>
  page.evaluate(
    ([s, p, ps, n]) => getComputedStyle(document.querySelectorAll(s)[n], ps)[p],
    [selector, prop, pseudo, nth],
  );
const settle = () => sleep(420);
const toView = async (page, selector, nth = 0) => {
  await page.locator(selector).nth(nth).scrollIntoViewIfNeeded();
  await page.mouse.move(2, 2); // park the pointer, so nothing is hovered by the scroll itself
  await sleep(1500); // the scroll reveal and the end of any hover transition
};
const flat = (v) => v === 'none' || v === '0px' || v === '0px 0px';

async function openLanding(options) {
  const context = await newContext(browser, options);
  const page = await context.newPage();
  page.setDefaultTimeout(120000);
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await sleep(1800);
  return { context, page };
}

// ── Hover with a real mouse (desktop) ─────────────────────────────────────────────────────────────────────
step('hover effects on the landing page (mouse, 1280px)');
{
  const { context, page } = await openLanding({ width: 1280, height: 900 });
  check(
    await page.evaluate(() => matchMedia('(hover: hover)').matches),
    'the browser reports hover support',
  );

  // Nav links: a light pill fades in over 150ms.
  const link = page.locator('.tw-nav-link').nth(1);
  check(
    (await style(page, '.tw-nav-link', 'opacity', '::before', 1)) === '0',
    'nav link: no pill at rest',
  );
  check(
    (await style(page, '.tw-nav-link', 'transitionDuration', '::before')) === '0.15s',
    'nav link: the pill fades in 150ms',
  );
  await link.hover();
  await settle();
  check(
    (await style(page, '.tw-nav-link', 'opacity', '::before', 1)) === '1',
    'nav link: the pill shows on hover',
  );

  // The arrow text link brightens and the arrow nudges 3px down.
  const arrow = '.tw-arrow-link';
  const restColor = await style(page, arrow, 'color');
  await page.locator(arrow).hover();
  await settle();
  check(
    restColor !== (await style(page, arrow, 'color')),
    `arrow link: brightens (${restColor} to ${await style(page, arrow, 'color')})`,
  );
  check(
    (await style(page, `${arrow} > span`, 'translate')) === '0px 3px',
    `arrow link: the arrow nudges 3px (${await style(page, `${arrow} > span`, 'translate')})`,
  );

  // The white pill on dark lifts and gains a stronger shadow.
  const white = page.locator('.tw-hero a', { hasText: 'Open your account' });
  const whiteShadow = await white.evaluate((el) => getComputedStyle(el).boxShadow);
  check(
    (await white.evaluate((el) => getComputedStyle(el).translate)) === 'none',
    'white pill: flat at rest',
  );
  await white.hover();
  await settle();
  check(
    (await white.evaluate((el) => getComputedStyle(el).translate)) === '0px -2px',
    'white pill: lifts 2px on hover',
  );
  check(
    whiteShadow !== (await white.evaluate((el) => getComputedStyle(el).boxShadow)),
    'white pill: the shadow gets stronger',
  );

  // The dark nav button and a secondary button.
  const dark = page.locator('.tw-nav a', { hasText: 'Sign in' });
  const darkRest = await dark.evaluate((el) => getComputedStyle(el).backgroundColor);
  await dark.hover();
  await settle();
  const darkHover = await dark.evaluate((el) => getComputedStyle(el).backgroundColor);
  check(darkRest !== darkHover, `dark button: darker token on hover (${darkRest} to ${darkHover})`);

  // The six card groups lift 3px, deepen the shadow, tint the edge and grow the icon tile.
  const groups = [
    ['problem', '#problem .tw-lift'],
    ['solution', '#solution .tw-lift'],
    ['feature', '#features .tw-lift'],
    ['built-for', '#built-for .tw-lift'],
    ['story', '#story .tw-lift'],
    ['closing', 'section[aria-labelledby="closing-title"] .tw-lift'],
  ];
  for (const [name, selector] of groups) {
    await toView(page, selector);
    const rest = {
      t: await style(page, selector, 'translate'),
      s: await style(page, selector, 'boxShadow'),
      b: await style(page, selector, 'borderColor'),
    };
    await page.locator(selector).first().hover();
    await settle();
    const hov = {
      t: await style(page, selector, 'translate'),
      s: await style(page, selector, 'boxShadow'),
      b: await style(page, selector, 'borderColor'),
      d: await style(page, selector, 'transitionDuration'),
    };
    check(
      rest.t === 'none' && hov.t === '0px -3px',
      `${name} card: lifts 3px (${rest.t} to ${hov.t})`,
    );
    check(rest.s !== hov.s, `${name} card: the shadow deepens`);
    check(
      rest.b !== hov.b,
      `${name} card: a faint accent tint on the edge (${rest.b} to ${hov.b})`,
    );
    check(
      hov.d.startsWith('0.22s, 0.22s, 0.22s'),
      `${name} card: translate, shadow and edge take 220ms (${hov.d})`,
    );
    if (await page.locator(`${selector} .tw-tile`).count()) {
      check(
        (await style(page, `${selector} .tw-tile`, 'scale')) === '1.06',
        `${name} card: the icon tile scales to 1.06`,
      );
    }
  }
  // Not in the list: nothing else lifts.
  for (const [name, selector] of [
    ['hero preview card', '.tw-preview .tw-card-dark'],
    ['fee card', '#fees .tw-card'],
    ['QIE card', '#built-on-qie .tw-card-dark'],
  ]) {
    await toView(page, selector);
    await page.locator(selector).first().hover();
    await settle();
    check((await style(page, selector, 'translate')) === 'none', `${name}: does not lift`);
  }

  // FAQ rows: a hover tint, and the + turns into an x when open.
  await toView(page, '#faq summary');
  const faqRest = await style(page, '#faq summary', 'backgroundColor');
  await page.locator('#faq summary').first().hover();
  await settle();
  check(
    faqRest !== (await style(page, '#faq summary', 'backgroundColor')),
    'FAQ row: a tint on hover',
  );
  await page.locator('#faq summary').first().click();
  await settle();
  check(
    (await style(page, '.tw-faq-plus', 'transform')).startsWith('matrix(0.70'),
    'FAQ row: the + turns 45 degrees when open',
  );

  // Footer links: full white and an underline that slides in.
  await toView(page, 'footer .tw-foot-link');
  const f = 'footer .tw-foot-link';
  check(
    (await style(page, f, 'backgroundSize')).startsWith('0px'),
    'footer link: no underline at rest',
  );
  await page.locator(f).first().hover();
  await settle();
  check(
    (await style(page, f, 'color')) === 'rgb(255, 255, 255)',
    'footer link: full white on hover',
  );
  check(
    (await style(page, f, 'backgroundSize')).startsWith('100%'),
    'footer link: the thin underline has slid in',
  );
  check((await style(page, f, 'transitionDuration')).startsWith('0.2s'), 'footer link: 200ms');
  await context.close();
}

// ── Keyboard focus: every hover has a :focus-visible twin ─────────────────────────────────────────────────
step('focus-visible twins (keyboard, 1280px)');
{
  const { context, page } = await openLanding({ width: 1280, height: 900 });
  await page.keyboard.press('Tab'); // switch the page to keyboard modality
  const focus = async (selector, nth = 0) => {
    await page.locator(selector).nth(nth).scrollIntoViewIfNeeded();
    await sleep(1300);
    await page.evaluate(([s, n]) => document.querySelectorAll(s)[n].focus(), [selector, nth]);
    await settle();
    return page.evaluate(
      ([s, n]) => document.querySelectorAll(s)[n].matches(':focus-visible'),
      [selector, nth],
    );
  };
  check(await focus('.tw-nav-link', 1), 'nav link takes keyboard focus');
  check(
    (await style(page, '.tw-nav-link', 'opacity', '::before', 1)) === '1',
    'nav link: the pill shows on focus',
  );
  check(await focus('.tw-arrow-link'), 'arrow link takes keyboard focus');
  check(
    (await style(page, '.tw-arrow-link > span', 'translate')) === '0px 3px',
    'arrow link: the arrow nudges on focus',
  );
  check(await focus('.tw-hero a.bg-surface'), 'white pill takes keyboard focus');
  check(
    (await style(page, '.tw-hero a.bg-surface', 'translate')) === '0px -2px',
    'white pill: lifts on focus',
  );
  check(
    await focus('section[aria-labelledby="closing-title"] a'),
    'a button inside a closing card takes keyboard focus',
  );
  check(
    (await style(page, 'section[aria-labelledby="closing-title"] .tw-lift', 'translate')) ===
      '0px -3px',
    'card: lifts while a control inside has keyboard focus',
  );
  check(await focus('#faq summary'), 'FAQ row takes keyboard focus');
  check(
    (await style(page, '#faq summary', 'backgroundColor')) !== 'rgba(0, 0, 0, 0)',
    'FAQ row: tint on focus',
  );
  check(await focus('footer .tw-foot-link'), 'footer link takes keyboard focus');
  check(
    (await style(page, 'footer .tw-foot-link', 'color')) === 'rgb(255, 255, 255)',
    'footer link: white on focus',
  );
  check(
    (await style(page, 'footer .tw-foot-link', 'backgroundSize')).startsWith('100%'),
    'footer link: the underline shows on focus',
  );
  check(
    (await style(page, 'footer .tw-foot-link', 'outlineColor')) === 'rgb(255, 255, 255)',
    'footer link: the focus ring is white on the dark band',
  );
  check(
    (await style(page, 'footer .tw-foot-link', 'outlineStyle')) === 'solid',
    'footer link: the focus ring is visible',
  );
  await context.close();
}

// ── A touch screen never keeps a hover state ──────────────────────────────────────────────────────────────
step('touch (375px, no hover)');
{
  const { context, page } = await openLanding({ width: 375, height: 812 });
  check(
    await page.evaluate(() => matchMedia('(hover: none)').matches),
    'the device reports no hover',
  );
  await toView(page, '#problem .tw-lift');
  await page.locator('#problem .tw-lift').first().tap();
  await settle();
  check(
    (await style(page, '#problem .tw-lift', 'translate')) === 'none',
    'a tapped card does not stay lifted',
  );
  check(
    (await style(page, '#problem .tw-lift .tw-tile', 'scale')) === 'none',
    'a tapped card does not keep a scaled icon',
  );
  await toView(page, '#faq summary');
  await page.locator('#faq summary').first().tap();
  await settle();
  check(
    (await style(page, '#faq summary', 'backgroundColor')) === 'rgba(0, 0, 0, 0)',
    'a tapped FAQ row keeps no tint',
  );
  await context.close();
}

// ── Reduced motion ────────────────────────────────────────────────────────────────────────────────────────
step('reduced motion (1280px)');
{
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    reducedMotion: 'reduce',
  });
  const page = await context.newPage();
  page.setDefaultTimeout(120000);
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await sleep(1200);
  await toView(page, '#problem .tw-lift');
  const rest = await style(page, '#problem .tw-lift', 'boxShadow');
  await page.locator('#problem .tw-lift').first().hover();
  await settle();
  check((await style(page, '#problem .tw-lift', 'translate')) === 'none', 'cards do not lift');
  check(
    (await style(page, '#problem .tw-lift .tw-tile', 'scale')) === 'none',
    'icon tiles do not scale',
  );
  check(
    rest !== (await style(page, '#problem .tw-lift', 'boxShadow')),
    'the shadow still changes (no movement)',
  );
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await sleep(500);
  await page.locator('.tw-arrow-link').hover();
  await settle();
  check(
    (await style(page, '.tw-arrow-link > span', 'translate')) === 'none',
    'the arrow does not nudge',
  );
  await page.locator('.tw-hero a.bg-surface').hover();
  await settle();
  check(
    flat(
      await page.locator('.tw-hero a.bg-surface').evaluate((el) => getComputedStyle(el).translate),
    ),
    'the white pill does not lift',
  );
  await context.close();
}

// ── The app: hover and the two fixes ──────────────────────────────────────────────────────────────────────
step('app hover (1280px) and the two fixes');
{
  const login = await newContext(browser, { width: 1280, height: 900 });
  const lp = await login.newPage();
  lp.setDefaultTimeout(120000);
  await signIn(lp);
  const stateFile = await login.storageState();
  const page = lp;

  await page.goto(`${BASE}/app`, { waitUntil: 'networkidle' }); // let the sign-in redirects finish first
  await sleep(1200);
  const side = 'aside nav a:not([aria-current])';
  const sideRest = await style(page, side, 'backgroundColor');
  await page.locator(side).first().hover();
  await settle();
  check(
    sideRest !== (await style(page, side, 'backgroundColor')),
    'sidebar item: a light pill on hover',
  );

  const tile = 'dl > div:has(> dt)';
  if (await page.locator(tile).count()) {
    const r = {
      b: await style(page, tile, 'borderColor'),
      s: await style(page, tile, 'boxShadow'),
    };
    await page.locator(tile).first().hover();
    await settle();
    check(
      r.b !== (await style(page, tile, 'borderColor')),
      'stat tile: the border colour changes on hover',
    );
    check(
      r.s === (await style(page, tile, 'boxShadow')) &&
        (await style(page, tile, 'translate')) === 'none',
      'stat tile: no lift and no shadow change',
    );
  } else check(false, 'no stat tile found on /app');

  await page.goto(`${BASE}/app/payments`, { waitUntil: 'networkidle' });
  await sleep(800);
  if (await page.locator('tbody tr').count()) {
    const r = await style(page, 'tbody tr', 'backgroundColor');
    await page.locator('tbody tr').first().hover();
    await settle();
    check(
      r !== (await style(page, 'tbody tr', 'backgroundColor')),
      'table row: a light tint on hover',
    );
  } else check(false, 'no table row found on /app/payments');

  // Fix 1: the top bar button is gone on the Send payment page and present elsewhere.
  const send = 'header a[href="/app/payments/new"]';
  check(
    (await page.locator(send).count()) === 1,
    'the top-bar "Send payment" button is on /app/payments',
  );
  await page.goto(`${BASE}/app/payments/new`, { waitUntil: 'networkidle' });
  await sleep(600);
  check(
    (await page.locator(send).count()) === 0,
    'the top-bar "Send payment" button is hidden on /app/payments/new',
  );
  await page.screenshot({ path: path.join(OUT, 'app-send-payment-1280.png') });

  // Fix 2: the user menu, desktop and phone.
  for (const [label, width, height] of [
    ['1280', 1280, 900],
    ['375', 375, 812],
  ]) {
    const context = await newContext(browser, { width, height, storageState: stateFile });
    const p = await context.newPage();
    p.setDefaultTimeout(120000);
    await p.goto(`${BASE}/app/payments/new`, { waitUntil: 'networkidle' });
    await sleep(800);
    const trigger = p.getByRole('button', { name: /account menu/i });
    await trigger.click();
    await sleep(250);
    const panel = p.locator('header [id]', { hasText: 'Sign out' }).first();
    check(await panel.isVisible(), `${label}: the user menu opens`);
    const geo = await panel.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const h1 = document.querySelector('h1')?.getBoundingClientRect();
      const top = document.elementFromPoint(
        r.left + r.width / 2,
        r.top + Math.min(20, r.height / 2),
      );
      return {
        onScreen: r.left >= 0 && r.right <= window.innerWidth,
        onTop: !!top && el.contains(top),
        overHeading: !!h1 && r.bottom > h1.top && r.top < h1.bottom,
        z: getComputedStyle(el).zIndex,
      };
    });
    check(geo.onScreen, `${label}: the panel stays inside the screen`);
    if (label === '375')
      check(
        !geo.overHeading,
        '375: the panel does not cover the page heading (it is a sheet above the tab bar)',
      );
    check(
      geo.onTop,
      `${label}: the panel is above the page content, never behind a heading (z-index ${geo.z}${geo.overHeading ? ', it overlays the heading as a dropdown does' : ''})`,
    );
    check(!(await hasHorizontalOverflow(p)), `${label}: no horizontal overflow with the menu open`);
    if (label === '375') {
      const v = await axeViolations(p);
      check(v.length === 0, `375: axe clean with the menu open ${JSON.stringify(v).slice(0, 200)}`);
      await p.screenshot({ path: path.join(OUT, 'user-menu-open-375.png') });
    }
    await p.keyboard.press('Escape');
    await sleep(250);
    check(!(await panel.isVisible().catch(() => false)), `${label}: Escape closes the user menu`);
    check(
      await p.evaluate(() => document.activeElement?.getAttribute('aria-expanded') === 'false'),
      `${label}: focus returns to the menu button`,
    );
    await trigger.click();
    await sleep(250);
    await p.mouse.click(Math.round(width / 2), Math.round(height / 2));
    await sleep(250);
    check(
      !(await panel.isVisible().catch(() => false)),
      `${label}: a click outside closes the user menu`,
    );
    if (label === '1280') {
      await trigger.click();
      await sleep(250);
      await p.locator('aside nav').getByRole('link', { name: 'Invoices' }).click();
      await p.waitForURL(/\/app\/invoices/);
      await sleep(600);
      check(
        !(await p
          .locator('header')
          .getByText('Sign out')
          .isVisible()
          .catch(() => false)),
        '1280: moving to another page closes the user menu',
      );
    }
    await context.close();
  }
  await login.close();
}

await browser.close();
console.log(state.failed ? '\nPHASE 3 PART 2: FAILED' : '\nPHASE 3 PART 2: ALL CHECKS PASSED');
