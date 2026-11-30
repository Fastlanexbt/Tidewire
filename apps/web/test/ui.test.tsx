import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { AmountDisplay } from '@/components/app/amount-display';
import { FeeBreakdown, formatBps } from '@/components/app/fee-breakdown';
import { isActive, NAV_ITEMS } from '@/components/app/nav';
import { stepsForStatus } from '@/components/app/payment-timeline';
import {
  INVOICE_STATUS_LOOK,
  PAYMENT_STATUS_LOOK,
  StatusBadge,
} from '@/components/app/status-badge';
import { shortHash } from '@/components/app/tx-link';
import { buttonClass } from '@/components/ui/button-styles';
import { gate } from '@/lib/security/route-gate';
import LandingPage from '@/app/page';

/** M4: the design system, the shell and the landing page (DESIGN_SYSTEM §2-5, HACKATHON_SCOPE.md). */

const web = path.resolve(import.meta.dirname, '..');
const read = (rel: string) => readFileSync(path.join(web, rel), 'utf8');

const CORE_NAV = [
  '/app',
  '/app/payments',
  '/app/batches',
  '/app/recipients',
  '/app/invoices',
  '/app/links',
  '/app/swap',
];
const CORE_APP_PAGES = [
  '',
  'payments',
  'payments/new',
  'batches',
  'recipients',
  'invoices',
  'invoices/new',
  'links',
  'swap',
];

describe('AppShell navigation (only the core /app routes)', () => {
  it('lists exactly the core routes, in order', () => {
    expect(NAV_ITEMS.map((i) => i.href)).toEqual(CORE_NAV);
  });

  it('has no entry for anything that is after the hackathon', () => {
    const labels = NAV_ITEMS.map((i) => i.label).join(' ');
    expect(labels).not.toMatch(
      /team|treasury|report|customer|notification|setting|admin|verification/i,
    );
  });

  it('every core /app page exists, and the post-hackathon marketing and settings pages do not', () => {
    for (const page of CORE_APP_PAGES) {
      expect(existsSync(path.join(web, 'app/app/(shell)', page, 'page.tsx')), page).toBe(true);
    }
    for (const gone of [
      'pricing',
      'about',
      'contact',
      'legal',
      'app/app/(shell)/settings',
      'app/app/(shell)/treasury',
      'app/app/(shell)/team',
      'app/admin',
    ]) {
      expect(existsSync(path.join(web, gone.startsWith('app/') ? '' : 'app', gone))).toBe(false);
    }
  });

  it('marks the page and its children active; Overview only on itself', () => {
    expect(isActive('/app', '/app')).toBe(true);
    expect(isActive('/app/payments', '/app')).toBe(false);
    expect(isActive('/app/payments/new', '/app/payments')).toBe(true);
    expect(isActive('/app/invoices/new', '/app/invoices')).toBe(true);
    expect(isActive('/app/payments-archive', '/app/payments')).toBe(false);
  });
});

describe('the dev-only /app/_design showcase', () => {
  it('is reachable without a session only outside production, and the page 404s in production', () => {
    const anonymous = { hasSessionCookie: false } as const;
    expect(gate({ pathname: '/app/_design', ...anonymous, devShowcase: true })).toEqual({
      action: 'next',
    });
    const prod = gate({ pathname: '/app/_design', ...anonymous, devShowcase: false });
    expect(prod.action).toBe('redirect');
    // Only that one path is exempt.
    expect(gate({ pathname: '/app', ...anonymous, devShowcase: true }).action).toBe('redirect');
    expect(read('app/app/%5Fdesign/page.tsx')).toMatch(/NODE_ENV === 'production'\) notFound\(\)/);
  });
});

describe('status badges: one table, text always present', () => {
  it('uses the labels from DESIGN_SYSTEM §2', () => {
    const labels = Object.fromEntries(
      Object.entries(PAYMENT_STATUS_LOOK).map(([k, v]) => [k, v.label]),
    );
    expect(labels).toMatchObject({
      DRAFT: 'Draft',
      PENDING_APPROVAL: 'Needs approval',
      AWAITING_FUNDING: 'Awaiting payment',
      SETTLING: 'Confirming on QIE',
      SETTLED_ON_CHAIN: 'Confirmed on QIE',
      PAYOUT_PROCESSING: 'Bank payout processing',
      COMPLETED: 'Completed',
      FAILED: 'Failed',
      UNDER_REVIEW: 'Under review',
    });
    expect(PAYMENT_STATUS_LOOK.SETTLING.pulse).toBe(true);
    expect(PAYMENT_STATUS_LOOK.SETTLED_ON_CHAIN.tone).toBe('success-outline');
    expect(Object.keys(INVOICE_STATUS_LOOK)).not.toContain('PARTIALLY_PAID');
  });

  it('renders the label as text', () => {
    expect(renderToStaticMarkup(<StatusBadge status="COMPLETED" />)).toContain('Completed');
    expect(renderToStaticMarkup(<StatusBadge kind="invoice" status="OVERDUE" />)).toContain(
      'Overdue',
    );
  });
});

describe('amounts and fees (bigint all the way to the screen)', () => {
  it('AmountDisplay groups digits, keeps two decimals and signs by direction', () => {
    const plain = renderToStaticMarkup(<AmountDisplay units={1_250_500_000n} />);
    expect(plain).toContain('1,250.50');
    expect(plain).toContain('USD');
    expect(renderToStaticMarkup(<AmountDisplay units={5_000_000n} direction="IN" />)).toContain(
      '+5.00',
    );
    expect(renderToStaticMarkup(<AmountDisplay units={5_000_000n} direction="OUT" />)).toContain(
      '−5.00',
    );
  });

  it('formatBps is whole-number math', () => {
    expect(formatBps(50)).toBe('0.50%');
    expect(formatBps(0)).toBe('0.00%');
    expect(formatBps(5)).toBe('0.05%');
    expect(formatBps(100)).toBe('1.00%');
    expect(formatBps(125)).toBe('1.25%');
  });

  it('FeeBreakdown shows the fee and the total, and only shows a network fee when it is given', () => {
    const base = {
      amountUnits: 1_000_000_000n,
      feeUnits: 5_000_000n,
      feeBps: 50,
    } as const;
    const collection = renderToStaticMarkup(
      <FeeBreakdown kind="collection" {...base} netUnits={995_000_000n} />,
    );
    expect(collection).toContain('Tidewire fee (0.50%)');
    expect(collection).toContain('You receive');
    expect(collection).toContain('995.00 USD');
    expect(collection).not.toContain('network fee');
    const payout = renderToStaticMarkup(
      <FeeBreakdown
        kind="payout"
        {...base}
        netUnits={1_005_000_000n}
        networkFeeDisplay="about 0.01 USD"
      />,
    );
    expect(payout).toContain('You pay');
    expect(payout).toContain('1,005.00 USD');
    expect(payout).toContain('Estimated network fee');
  });
});

describe('timeline, transaction id and buttons', () => {
  it('stepsForStatus marks what is done, current and stopped', () => {
    const states = (s: Parameters<typeof stepsForStatus>[0]) =>
      stepsForStatus(s).map((step) => step.state);
    expect(states('SETTLING')).toEqual(['done', 'done', 'done', 'current', 'upcoming']);
    expect(states('COMPLETED')).toEqual(['done', 'done', 'done', 'done', 'done']);
    expect(states('FAILED')).toEqual(['done', 'done', 'failed', 'upcoming', 'upcoming']);
  });

  it('shortHash keeps the first 6 and last 4 characters', () => {
    expect(shortHash(`0x${'ab12'.repeat(16)}`)).toBe('0xab12…ab12');
  });

  it('buttonClass: variants, sizes, full width, and a link has no fixed height', () => {
    expect(buttonClass({ variant: 'primary', size: 'lg' })).toContain('h-12');
    expect(buttonClass({ variant: 'destructive' })).toContain('bg-danger-600');
    expect(buttonClass({ full: true })).toContain('w-full');
    expect(buttonClass({ variant: 'link' })).not.toMatch(/\bh-\d/);
  });
});

describe('landing page', () => {
  const html = renderToStaticMarkup(<LandingPage />);

  it('has the hero, the steps, the features, fees, "Built on QIE", FAQ and footer', () => {
    // The headline is two centred lines (the second one amber), so each line is checked on its own.
    expect(html).toContain('Get paid across borders.');
    expect(html).toContain('Pay your team the same day.');
    expect(html).toContain('Get started');
    expect(html).toContain('See how it works');
    // The hero paragraph, word for word.
    expect(html.replace(/\s+/g, ' ')).toContain(
      'Invoice clients, send money and get paid in QUSDC, a digital dollar on QIE. Payments settle in seconds, you see every fee before you confirm, and your keys stay on your device.',
    );
    // No "digital dollars" and no "Open your account" left on the landing page or in the footer.
    expect(html).not.toContain('digital dollars');
    expect(html).not.toContain('Open your account');
    for (const section of [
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
    ]) {
      expect(html).toContain(`id="${section}"`);
    }
    expect(html).toContain('Create an invoice');
    expect(html).toContain('Your client pays in QUSDC');
    expect(html).toContain('You get the exact dollars, in seconds');
  });

  it('"Built on QIE" lists only what is true: QIE Wallet, QUSDC and QIEDEX, with QIE ID as a "Coming soon" line and no QIE Oracle', () => {
    const section = html.slice(html.indexOf('id="built-on-qie"'), html.indexOf('id="faq"'));
    for (const name of ['QIE Wallet', 'QUSDC', 'QIEDEX']) {
      expect(section, name).toContain(name);
    }
    expect(section).toContain('Coming soon: QIE ID names');
    expect(section).not.toContain('QIE Oracle');
    expect(html).not.toMatch(/QIE Oracle|oracle/i);
  });

  it('the footer carries the non-custodial disclaimer', () => {
    expect(html).toContain('Tidewire is non-custodial software.');
    expect(html).toContain('Tidewire does not hold funds or provide banking services.');
  });

  it('promises nothing that is after the hackathon (no team approvals, built-in wallet, Global)', () => {
    expect(html).not.toMatch(/team approvals|built-in wallet|global account|2fa|admin/i);
  });

  it('has no Pricing, About or Contact page or link', () => {
    expect(html).not.toMatch(/href="\/(pricing|about|contact|legal)/);
  });

  it('ships no wallet code: the root layout and the landing page do not load the wallet providers', () => {
    expect(read('app/layout.tsx')).not.toMatch(/providers|wagmi/);
    expect(read('app/page.tsx')).not.toMatch(/providers|wagmi/);
  });
});

describe('design tokens and fonts (DESIGN_SYSTEM §2)', () => {
  const css = read('app/tokens.css');

  it('defines the spec colors exactly', () => {
    for (const [name, value] of Object.entries({
      'brand-600': '#17664c',
      'brand-700': '#10523d',
      'brand-900': '#0a2e23',
      'accent-400': '#e8a04a',
      bg: '#faf9f6',
      text: '#1c1a17',
      'text-muted': '#6b665e',
      border: '#e6e2da',
      'danger-600': '#b42318',
      'success-600': '#15803d',
    })) {
      expect(css, name).toContain(`--color-${name}: ${value};`);
    }
  });

  it('defines the three font families, the type scale and tabular numbers', () => {
    expect(css).toContain('--font-sans:');
    expect(css).toContain('--font-mono:');
    expect(css).toContain('--font-display:');
    for (const size of ['display: 56px', 'h1: 28px', 'body: 14px', 'amount-xl: 36px']) {
      expect(css).toContain(`--text-${size}`);
    }
    expect(css).toMatch(/html\s*{[^}]*font-variant-numeric: tabular-nums/);
    expect(css).toMatch(/\.t-amount\s*{[^}]*tabular-nums/);
  });

  it('loads Inter Tight (400, 500, 600) and IBM Plex Mono (400, 500) through next/font', () => {
    const layout = read('app/layout.tsx');
    expect(layout).toContain('Inter_Tight');
    expect(layout).toContain('IBM_Plex_Mono');
    expect(layout).toMatch(/Inter_Tight\(\{\s*weight: \['400', '500', '600'\]/);
    expect(layout).toMatch(/IBM_Plex_Mono\(\{\s*weight: \['400', '500'\]/);
    // the old faces are gone
    expect(layout).not.toMatch(/geist|Instrument_Serif/i);
    expect(css).toContain("'Inter Tight'");
    expect(css).toContain("'IBM Plex Mono'");
  });
});

describe('UI copy and style rules', () => {
  function walk(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
      const full = path.join(dir, name);
      if (statSync(full).isDirectory()) return name === 'api' ? [] : walk(full);
      return /\.tsx$/.test(name) ? [full] : [];
    });
  }
  const files = ['app', 'components'].flatMap((d) => walk(path.join(web, d)));
  const stripComments = (s: string) =>
    s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

  it('scans a real number of files', () => {
    expect(files.length).toBeGreaterThan(60);
  });

  it('uses no gradients and no emojis in the UI', () => {
    const emoji = /\p{Extended_Pictographic}/u;
    for (const f of files) {
      const src = stripComments(readFileSync(f, 'utf8'));
      expect(src, f).not.toMatch(/gradient/i);
      expect(emoji.test(src), f).toBe(false);
    }
  });

  it('uses no crypto jargon (gas, wei, nonce, ABI) in UI text', () => {
    const jargon = />[^<>{}]*\b(gas|wei|nonce|ABI)\b[^<>{}]*</i;
    const quoted = /['"`][^'"`\n]*\b(gas|wei|nonce|ABI)\b[^'"`\n]*['"`]/i;
    for (const f of files) {
      const src = stripComments(readFileSync(f, 'utf8'));
      expect(jargon.test(src), `${f} (JSX text)`).toBe(false);
      // Quoted strings that are copy (contain a space), not identifiers or class names.
      const copy = src.match(new RegExp(quoted.source, 'gi')) ?? [];
      expect(
        copy.filter((s) => /\s/.test(s)),
        f,
      ).toEqual([]);
    }
  });
});
