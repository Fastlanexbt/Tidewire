import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import LandingPage from '@/app/page';
import {
  HERO_IMAGE,
  HERO_IMAGE_FILE,
  heroImageAvailable,
  LIVE_PAYMENTS,
  MAINNET_ROUTER,
  REPO_URL,
} from '@/lib/brand';

/** The reskin (docs/TIDEWIRE_RESKIN_PROMPT.md): structure, honesty, tokens, motion and contrast of the landing page. */

const web = path.resolve(import.meta.dirname, '..');
const repo = path.resolve(web, '../..');
const read = (p: string) => readFileSync(p, 'utf8');
const html = renderToStaticMarkup(<LandingPage />);

describe('landing sections, in the order of the brief', () => {
  it('renders hero, problem, solution, how it works, features, individual, control, fees, business, QIE proof, FAQ and the closing cards in order', () => {
    const order = [
      'id="top"',
      'id="problem"',
      'id="solution"',
      'id="how-it-works"',
      'id="features"',
      'id="individual"',
      'id="control"',
      'id="fees"',
      'id="built-for"',
      'id="built-on-qie"',
      'id="faq"',
      'id="closing-title"',
    ].map((marker) => html.indexOf(marker));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it('has three numbered steps, three problem cards, three solution cards and three feature cards', () => {
    const between = (a: string, b: string) => html.slice(html.indexOf(a), html.indexOf(b));
    expect(between('id="how-it-works"', 'id="features"').match(/tw-step-dot/g)).toHaveLength(3);
    expect(
      between('id="problem"', 'id="solution"').match(/class="tw-card tw-lift h-full"/g),
    ).toHaveLength(3);
    expect(
      between('id="solution"', 'id="how-it-works"').match(/class="tw-card tw-lift h-full"/g),
    ).toHaveLength(3);
    expect(between('id="features"', 'id="fees"').match(/tw-tick|tw-dash/g)?.length).toBeGreaterThan(
      3,
    );
  });

  it('the FAQ is native <details> (keyboard and screen-reader friendly), with the + that turns into an x', () => {
    const faq = html.slice(html.indexOf('id="faq"'));
    expect(faq.match(/<details/g)?.length).toBeGreaterThanOrEqual(6);
    expect(faq).toContain('tw-faq-plus');
  });

  it('the dashboard preview is labelled "Sample workspace", and no named example person is left', () => {
    expect(html).toContain('Sample workspace');
    expect(html).not.toMatch(/Maya|Northwind|One month with Tidewire/);
  });
});

describe('the rewrite: every claim is true and nothing is overstated', () => {
  const text = html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

  it('is a payments app built on QIE: never infrastructure or a rail', () => {
    expect(text).toContain('A payments app built on QIE');
    expect(text).not.toMatch(/infrastructure|payment rail|\brails?\b/i);
  });

  it('the QIE Wallet card says what the app does, and nothing says "sign in with QIE Wallet"', () => {
    expect(text).toContain(
      'Connect QIE Wallet or any EVM wallet, or create a wallet in your browser.',
    );
    expect(text).not.toMatch(/sign in with (a )?(QIE )?wallet/i);
  });

  it('QIEDEX is described for invoices and payment links only, with no dollar limit and no claim for receipts', () => {
    expect(text).toContain(
      'A payer holding QIE can swap to dollars at checkout on invoices and payment links',
    );
    // No swap limit anywhere on the page (the old note said roughly $130 to $140 per swap, thin liquidity).
    expect(/\$\s?1[34]\d\b|\b1[34]0\b|liquidity|per swap/i.exec(text)?.[0]).toBeUndefined();
    // No sentence about swapping mentions a receipt (the receipt page has no swap).
    const sentences = html
      .replace(/<\/(li|p|h\d|dd|dt)>/g, '. ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .split(/(?<=\.)\s/);
    const swapSentences = sentences.filter((s) => /\bswap/i.test(s));
    expect(swapSentences.length).toBeGreaterThan(0);
    for (const sentence of swapSentences) expect(sentence).not.toMatch(/receipt/i);
  });

  it('the QIE Oracle is not claimed anywhere, and QIE ID is only a small "Coming soon" line', () => {
    expect(text).not.toMatch(/oracle/i);
    const ids = [...text.matchAll(/QIE ID/g)];
    expect(ids).toHaveLength(1);
    expect(text).toContain('Coming soon: QIE ID names, once QIE publishes a resolver.');
  });

  it('the Individual section lists what the app does, with swap as one line', () => {
    const section = text.slice(text.indexOf('For individuals'), text.indexOf('What you control'));
    for (const part of [
      'Pay an invoice or a payment link',
      'Send to an address or an @handle',
      'Request payment',
      'Balances in one place',
      'History with live status',
      'You can also swap between QIE and QUSDC in the app.',
    ]) {
      expect(section, part).toContain(part);
    }
  });

  it('what you control: keys on the device, fees first, and the published 0.5% / 0% / 1% cap', () => {
    expect(text).toContain('Your keys stay on your device');
    expect(text).toContain('Every fee is shown first');
    const fees = text.slice(text.indexOf('Fees you can read in one line'));
    expect(fees.slice(0, 400)).toMatch(/0\.5(0)?%/);
    expect(fees.slice(0, 400)).toMatch(/\b0(\.00)?%/);
    expect(fees.slice(0, 400)).toMatch(/\b1(\.00)?%/);
  });

  it('the live proof links the real router contract on the explorer and the repository', () => {
    const proof = html.slice(html.indexOf('data-testid="live-proof"'), html.indexOf('id="faq"'));
    expect(proof).toContain('Live on QIE Mainnet');
    expect(proof).toContain(`href="https://mainnet.qie.digital/address/${MAINNET_ROUTER}#code"`);
    expect(proof).toContain(MAINNET_ROUTER);
    expect(proof).toContain(`href="${REPO_URL}"`);
    expect(proof).toContain('Open source on GitHub');
  });

  it('the page sets Open Graph and Twitter text that matches it (and no hard-coded domain)', () => {
    const layout = read(path.join(web, 'app/layout.tsx'));
    expect(layout).toContain('openGraph');
    expect(layout).toContain("twitter: { card: 'summary'");
    expect(layout).toContain('a payments app built on QIE');
    expect(layout).not.toMatch(/https?:\/\/(?!localhost)/);
  });
});

describe('honesty: nothing on the page is invented', () => {
  it('every transaction the proof strip links to is recorded in docs/MAINNET_LIVE_TEST.md', () => {
    const doc = read(path.join(repo, 'docs/MAINNET_LIVE_TEST.md'));
    expect(LIVE_PAYMENTS).toHaveLength(2);
    for (const payment of LIVE_PAYMENTS) {
      expect(doc, payment.hash).toContain(payment.hash);
      expect(html).toContain(`https://mainnet.qie.digital/tx/${payment.hash}`);
    }
    expect(html).toContain('2 real payments verified');
    expect(html).toContain('Live on QIE mainnet');
    expect(html).toContain('QUSDC settlement');
  });

  it('every explorer transaction link on the page comes from that document', () => {
    const doc = read(path.join(repo, 'docs/MAINNET_LIVE_TEST.md'));
    for (const [, hash] of html.matchAll(/\/tx\/(0x[0-9a-f]{64})/g)) {
      expect(doc).toContain(hash as string);
    }
  });

  it('does not promise anything that is after the hackathon', () => {
    expect(html).not.toMatch(
      /team approvals|built-in wallet|global account|2fa|admin|virtual card/i,
    );
  });
});

describe('the hero photo', () => {
  it('is one constant, used from one place, and the file is where the constant says', () => {
    expect(HERO_IMAGE).toBe('/img/vitaly-gariev-BmsI7XzQHkc-unsplash.jpg');
    expect(HERO_IMAGE).toBe(`/img/${HERO_IMAGE_FILE}`);
    expect(existsSync(path.join(web, 'public/img', HERO_IMAGE_FILE))).toBe(true);
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        if (['node_modules', '.next', 'public'].includes(name)) continue;
        const full = path.join(dir, name);
        if (statSync(full).isDirectory()) walk(full);
        else if (/\.(tsx?|css|mjs)$/.test(name) && read(full).includes('vitaly-gariev')) {
          offenders.push(path.relative(web, full).split(path.sep).join('/'));
        }
      }
    };
    for (const dir of ['app', 'components', 'lib']) walk(path.join(web, dir));
    // the constant lives in lib/brand.ts; the test itself mentions it, and is not scanned
    expect(offenders).toEqual(['lib/brand.ts']);
    expect(typeof heroImageAvailable()).toBe('boolean');
  });

  it('is decorative (empty alt, hidden from assistive technology) and the credit is recorded', () => {
    const hero = read(path.join(web, 'components/marketing/hero.tsx'));
    expect(hero).toContain('alt=""');
    expect(hero).toContain('aria-hidden="true"');
    expect(hero).toContain('priority');
    expect(hero).toContain('sizes="100vw"');
    expect(read(path.join(repo, 'docs/design/hero-credit.md')).trim()).toBe(
      'Hero photo: Vitaly Gariev on Unsplash, ID BmsI7XzQHkc (Unsplash License).',
    );
  });

  it('is dimmed and tinted in CSS from tokens (the file is never edited), with the specified treatment', () => {
    const css = read(path.join(web, 'app/landing.css'));
    const tokens = read(path.join(web, 'app/tokens.css'));
    expect(css).toMatch(/\.tw-hero-photo\s*{[^}]*object-position: 70% 40%/);
    expect(css).toMatch(
      /filter: blur\(var\(--hero-blur\)\) brightness\(var\(--hero-brightness\)\) saturate\(var\(--hero-saturate\)\)/,
    );
    expect(tokens).toContain('--hero-blur: 2px');
    expect(tokens).toContain('--hero-brightness: 0.45');
    expect(tokens).toContain('--hero-saturate: 0.7');
    expect(tokens).toContain('--hero-scale: 1.04');
    expect(tokens).toContain('--hero-overlay-top: 88%');
    expect(tokens).toContain('--hero-overlay-bottom: 68%');
  });
});

describe('tokens: no raw colours in components, and the existing palette is untouched', () => {
  const files = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const full = path.join(dir, name);
      return statSync(full).isDirectory() ? files(full) : /\.tsx?$/.test(name) ? [full] : [];
    });
  const strip = (s: string) =>
    s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

  it('has no hex colour in the marketing components, the shared UI or the auth card', () => {
    const scanned = [
      ...files(path.join(web, 'components/marketing')),
      ...files(path.join(web, 'components/ui')),
      path.join(web, 'components/auth/auth-card.tsx'),
    ];
    for (const file of scanned) {
      const src = strip(read(file)).replace(/href=\{?[`'"][^`'"]*#[\w-]+/g, '');
      expect(src, file).not.toMatch(/#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b|rgb\(|rgba\(/);
    }
  });

  it('landing.css uses only token variables (no hex colours)', () => {
    expect(strip(read(path.join(web, 'app/landing.css')))).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
  });

  it('adds derived tokens and changes no existing colour', () => {
    const css = read(path.join(web, 'app/tokens.css'));
    for (const [name, value] of Object.entries({
      'brand-50': '#eef6f2',
      'brand-100': '#d6ebe1',
      'brand-200': '#aed6c3',
      'brand-500': '#1f7a5c',
      'brand-600': '#17664c',
      'brand-700': '#10523d',
      'brand-900': '#0a2e23',
      'accent-400': '#e8a04a',
      'accent-50': '#fdf5ea',
      bg: '#faf9f6',
      surface: '#ffffff',
      'surface-2': '#f4f2ee',
      border: '#e6e2da',
      text: '#1c1a17',
      'text-muted': '#6b665e',
    })) {
      expect(css, name).toContain(`--color-${name}: ${value};`);
    }
    expect(css).toContain('--color-brand-950:');
    expect(css).toContain('--color-accent-100:');
  });
});

describe('motion respects prefers-reduced-motion', () => {
  const css = read(path.join(web, 'app/landing.css'));

  it('turns off every animation and shows every revealed element', () => {
    const block = css.slice(css.lastIndexOf('@media (prefers-reduced-motion: reduce)'));
    for (const cls of ['.tw-rise', '.tw-hero-amber', '.tw-dash', '.tw-tick', '.tw-grow']) {
      expect(block, cls).toContain(cls);
    }
    expect(block).toMatch(/\[data-reveal\]\s*{[^}]*opacity: 1 !important/);
    expect(read(path.join(web, 'app/globals.css'))).toMatch(
      /prefers-reduced-motion: reduce\)\s*{\s*html\s*{\s*scroll-behavior: auto/,
    );
  });

  it('the reveal wrapper reads the preference too and leaves content visible without JavaScript', () => {
    const reveal = read(path.join(web, 'components/marketing/reveal.tsx'));
    expect(reveal).toContain('prefers-reduced-motion: reduce');
    // nothing is hidden in the server-rendered HTML
    expect(html).not.toContain('data-reveal="pending"');
  });
});

/** WCAG contrast from the token values themselves. */
function channel(v: number): number {
  const c = v / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}
type Rgb = [number, number, number];
const luminance = ([r, g, b]: Rgb) =>
  0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
const contrast = (a: Rgb, b: Rgb) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
};
const mix = (top: Rgb, bottom: Rgb, alpha: number): Rgb =>
  top.map((c, i) => c * alpha + (bottom[i] as number) * (1 - alpha)) as Rgb;

describe('accessibility: contrast (AA) computed from the tokens', () => {
  const css = read(path.join(web, 'app/tokens.css'));
  const color = (name: string): Rgb => {
    const m = new RegExp(`--color-${name}:\\s*#([0-9a-fA-F]{6})`).exec(css);
    if (!m) throw new Error(`token ${name} not found`);
    const hex = m[1] as string;
    return [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;
  };

  it('text on the light page, cards and panels is at least 4.5:1', () => {
    for (const [fg, bg] of [
      ['text', 'bg'],
      ['text', 'surface'],
      ['text-muted', 'bg'],
      ['text-muted', 'surface'],
      ['text-muted', 'surface-2'],
      ['text-muted', 'brand-50'],
      ['text-muted', 'accent-50'],
      ['brand-600', 'surface'],
    ] as const) {
      expect(contrast(color(fg), color(bg)), `${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('text on the dark sea-green surfaces is at least 4.5:1', () => {
    for (const fg of ['text-inverse', 'brand-50', 'brand-100', 'brand-200', 'accent-400']) {
      for (const bg of ['brand-900', 'brand-950']) {
        expect(contrast(color(fg), color(bg)), `${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('buttons: white on the primary and dark pills, dark on the white pill and on the amber chip', () => {
    expect(contrast(color('text-inverse'), color('brand-600'))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(color('text-inverse'), color('brand-900'))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(color('brand-900'), color('surface'))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(color('brand-900'), color('accent-400'))).toBeGreaterThanOrEqual(4.5);
  });

  it('the nav pill: dark text on the frosted fill, over the dark hero and over the light page', () => {
    for (const behind of ['brand-900', 'bg']) {
      const fill = mix(color('surface'), color(behind), 0.82);
      expect(contrast(color('text'), fill), `nav text over ${behind}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('white text on the photo: the WORST case (the brightest possible photo pixel) still passes', () => {
    // brightness(0.45) caps any pixel at 255 * 0.45; the overlay is brand-900 at 88% (top) to 68% (bottom).
    const brightest: Rgb = [255 * 0.45, 255 * 0.45, 255 * 0.45];
    for (const opacity of [0.88, 0.68]) {
      const worst = mix(color('brand-900'), brightest, opacity);
      for (const fg of ['brand-50', 'brand-100', 'text-inverse']) {
        expect(contrast(color(fg), worst), `${fg} at ${opacity}`).toBeGreaterThanOrEqual(4.5);
      }
      // the amber headline line is large text (3:1 required); it clears 4.5:1 as well
      expect(contrast(color('accent-400'), worst), `amber at ${opacity}`).toBeGreaterThanOrEqual(
        4.5,
      );
    }
  });
});
