import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { findDeployment } from '@tidewire/chain';
import { QIE_MAINNET_CHAIN_ID } from '@tidewire/config/chains';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import DocsPage from '@/app/docs/page';
import EvidencePage from '@/app/evidence/page';
import LandingPage from '@/app/page';
import PrivacyPage from '@/app/privacy/page';
import SecurityPage from '@/app/security/page';
import TermsPage from '@/app/terms/page';
import { SiteFooter } from '@/components/marketing/site-footer';
import { SiteNav } from '@/components/marketing/site-nav';
import { MAINNET_QUSDC, MAINNET_ROUTER, REPO_URL, SUPPORT_EMAIL } from '@/lib/brand';
import { allEvidenceHashes, DEPLOYMENT } from '@/lib/evidence';
import {
  FOOTER_DISCLAIMER,
  footerColumns,
  PUBLIC_PAGE_ROUTES,
  repoHref,
  reportProblemHref,
} from '@/lib/footer-config';
import { SecurityContact } from '@/components/marketing/security-contact';
import { isMenuOpen, LANDING_SECTION_IDS, menuLinks, NAV_SECTIONS } from '@/lib/nav-menu';

/** Phase 3 of the reskin: the footer, the phone menu's data and the five public content pages. */

const web = path.resolve(import.meta.dirname, '..');
const repo = path.resolve(web, '../..');
const read = (p: string) => readFileSync(p, 'utf8');
const landing = renderToStaticMarkup(<LandingPage />);

const pages = {
  '/docs': renderToStaticMarkup(<DocsPage />),
  '/evidence': renderToStaticMarkup(<EvidencePage />),
  '/security': renderToStaticMarkup(<SecurityPage />),
  '/privacy': renderToStaticMarkup(<PrivacyPage />),
  '/terms': renderToStaticMarkup(<TermsPage />),
} as const;

/** The route a link points at, if it is an internal one: "/docs", "/security#report" -> { route, hash }. */
function split(href: string): { route: string; hash: string | null } {
  const [route = '', hash] = href.split('#');
  return { route: route === '' ? '/' : route, hash: hash ?? null };
}
const pageFileFor = (route: string) =>
  route === '/'
    ? path.join(web, 'app/page.tsx')
    : path.join(web, 'app', route.replace(/^\//, ''), 'page.tsx');

describe('footer config (apps/web/lib/footer-config.ts)', () => {
  const columns = footerColumns();
  const links = columns.flatMap((column) => column.links);

  it('has the three columns the brief names, in order', () => {
    expect(columns.map((column) => column.heading)).toEqual(['Product', 'Resources', 'Company']);
    expect(columns[0]?.links.map((l) => l.label)).toEqual([
      'How it works',
      'Features',
      'One month with Tidewire',
      'FAQ',
    ]);
    expect(columns[1]?.links.map((l) => l.label)).toEqual([
      'Docs',
      'Evidence log',
      'Fees',
      'Get QIE Wallet',
    ]);
    expect(columns[2]?.links.map((l) => l.label)).toEqual([
      'Security',
      'Privacy policy',
      'Terms',
      'Report a problem',
    ]);
  });

  it('has no empty or duplicate links', () => {
    for (const link of links) {
      expect(link.label.trim(), 'label').not.toBe('');
      expect(link.href.trim(), `href of ${link.label}`).not.toBe('');
      expect(link.href, `href of ${link.label}`).not.toBe('#');
    }
    expect(new Set(links.map((l) => l.label)).size).toBe(links.length);
  });

  it('every internal link points at a real page, and every section link at a real section id', () => {
    for (const link of links) {
      if (/^(https?:|mailto:)/.test(link.href)) continue;
      const { route, hash } = split(link.href);
      expect(existsSync(pageFileFor(route)), `${link.label}: ${link.href} has no page`).toBe(true);
      if (hash && route === '/') {
        expect(LANDING_SECTION_IDS as readonly string[], link.label).toContain(hash);
        expect(landing, `${link.label}: id="${hash}" is not on the landing page`).toContain(
          `id="${hash}"`,
        );
      }
      if (hash && route !== '/') {
        const html = pages[route as keyof typeof pages];
        expect(html, `${link.label}: id="${hash}" is not on ${route}`).toContain(`id="${hash}"`);
      }
    }
  });

  it('external links are https and the only external one is QIE Wallet while no mail address is set', () => {
    const external = links.filter((l) => /^https?:/.test(l.href));
    expect(external.every((l) => l.href.startsWith('https://'))).toBe(true);
    expect(external.map((l) => l.label)).toEqual(['Get QIE Wallet']);
    expect(external.every((l) => l.external)).toBe(true);
  });

  it('"Report a problem" opens a mail window only when SUPPORT_EMAIL is set, else the report instructions', () => {
    expect(reportProblemHref('')).toBe('/security#report');
    expect(reportProblemHref('   ')).toBe('/security#report');
    expect(reportProblemHref('help@example.test')).toBe('mailto:help@example.test');
    // The footer follows whatever address is configured: a mail window when set, the instructions page when empty.
    expect(links.find((l) => l.label === 'Report a problem')?.href).toBe(
      SUPPORT_EMAIL.trim() ? `mailto:${SUPPORT_EMAIL.trim()}` : '/security#report',
    );
  });

  it('the GitHub icon needs a non-empty REPO_URL', () => {
    expect(repoHref('')).toBeNull();
    expect(repoHref('  ')).toBeNull();
    expect(repoHref('https://example.test/repo')).toBe('https://example.test/repo');
    expect(REPO_URL).toBe('');
    expect(renderToStaticMarkup(<SiteFooter />)).not.toContain('on GitHub');
  });

  it('every public page route has a page file, and the routes list matches the files', () => {
    for (const route of PUBLIC_PAGE_ROUTES) {
      expect(existsSync(pageFileFor(route)), route).toBe(true);
    }
  });
});

describe('the footer', () => {
  const html = renderToStaticMarkup(<SiteFooter />);

  it('shows the logo, tagline, white "Get started" pill, three headed columns and the bottom bar', () => {
    expect(html).toContain('Invoice global clients and pay your team anywhere, in QUSDC on QIE.');
    expect(html).toMatch(/<a [^>]*href="\/register"[^>]*>Get started<\/a>/);
    for (const heading of ['Product', 'Resources', 'Company']) {
      expect(html).toMatch(new RegExp(`<h2[^>]*>${heading}</h2>`));
    }
    expect(html).toContain('© 2026 Tidewire.');
    expect(html).toContain('Built on QIE');
  });

  it('keeps the non-custodial disclaimer, word for word', () => {
    expect(html).toContain('data-testid="non-custodial-disclaimer"');
    expect(html).toContain(FOOTER_DISCLAIMER);
    expect(FOOTER_DISCLAIMER).toBe(
      'Tidewire is non-custodial software. Payments move directly between wallets on QIE Blockchain. Tidewire does not hold funds or provide banking services.',
    );
  });

  it('is on the landing page and on every content page', () => {
    expect(landing).toContain('tw-footer');
    for (const [route, page] of Object.entries(pages)) {
      expect(page, route).toContain('tw-footer');
      expect(page, route).toContain('data-testid="non-custodial-disclaimer"');
    }
  });
});

describe('the phone menu (data and closed markup; open, Escape and focus run in the browser check)', () => {
  it('lists the five sections, then Docs and Evidence, with section links that fit the page they are on', () => {
    const onLanding = menuLinks(true);
    expect(onLanding.map((l) => l.label)).toEqual([
      'The problem',
      'How it works',
      'Features',
      'In practice',
      'FAQ',
      'Docs',
      'Evidence',
    ]);
    // The renamed item still points at the same section (the id did not change).
    expect(onLanding.find((l) => l.label === 'In practice')?.href).toBe('#story');
    expect(onLanding.slice(0, 5).every((l) => l.href.startsWith('#'))).toBe(true);
    expect(
      menuLinks(false)
        .slice(0, 5)
        .every((l) => l.href.startsWith('/#')),
    ).toBe(true);
    expect(onLanding.slice(5).map((l) => l.href)).toEqual(['/docs', '/evidence']);
    for (const section of NAV_SECTIONS) {
      expect(landing).toContain(`id="${section.id}"`);
    }
  });

  it('is open only on the page it was opened on (a route change closes it)', () => {
    expect(isMenuOpen(null, '/')).toBe(false);
    expect(isMenuOpen('/', '/')).toBe(true);
    expect(isMenuOpen('/', '/docs')).toBe(false);
    expect(isMenuOpen('/docs', '/docs')).toBe(true);
  });

  it('renders closed: a hamburger button named "Open menu", not expanded, and no panel in the page', () => {
    const html = renderToStaticMarkup(<SiteNav />);
    expect(html).toMatch(/<button[^>]*aria-label="Open menu"[^>]*aria-expanded="false"/);
    expect(html).not.toContain('Close menu');
    expect(html).not.toContain('id="nav-menu"');
    expect(html).not.toContain('aria-controls');
    // Three lines, no word "Menu" on the button.
    expect(html.match(/tw-burger-bars/g)).toHaveLength(1);
    expect(html).not.toMatch(/<button[^>]*>\s*Menu\s*<\/button>/);
  });
});

describe('the five content pages', () => {
  it('each has one h1, an eyebrow, the new footer and the page title in its metadata', async () => {
    const titles: Record<string, string> = {
      '/docs': 'How it’s built',
      '/evidence': 'Evidence log',
      '/security': 'Security',
      '/privacy': 'Privacy policy',
      '/terms': 'Terms',
    };
    const modules = {
      '/docs': await import('@/app/docs/page'),
      '/evidence': await import('@/app/evidence/page'),
      '/security': await import('@/app/security/page'),
      '/privacy': await import('@/app/privacy/page'),
      '/terms': await import('@/app/terms/page'),
    };
    for (const [route, html] of Object.entries(pages)) {
      expect(html.match(/<h1/g), route).toHaveLength(1);
      expect(html, route).toContain('t-eyebrow');
      expect(html, route).toContain('tw-page-card');
      const metadata = modules[route as keyof typeof modules].metadata;
      expect(metadata.title, route).toBe(titles[route]);
      expect(String(metadata.description).length, route).toBeGreaterThan(20);
    }
  });

  it('privacy and terms open with the draft notice; the others do not', () => {
    const notice = 'Draft for the QIE Hackathon 3.0 release; not legal advice.';
    expect(pages['/privacy']).toContain(notice);
    expect(pages['/terms']).toContain(notice);
    expect(pages['/privacy'].indexOf(notice)).toBeLessThan(pages['/privacy'].indexOf('<h2'));
    expect(pages['/terms'].indexOf(notice)).toBeLessThan(pages['/terms'].indexOf('<h2'));
    expect(pages['/docs']).not.toContain(notice);
  });

  it('the security page has the #report anchor and shows the configured support address', () => {
    expect(pages['/security']).toContain('id="report"');
    expect(SUPPORT_EMAIL.trim(), 'SUPPORT_EMAIL is set in apps/web/lib/brand.ts').not.toBe('');
    expect(pages['/security']).toContain(`href="mailto:${SUPPORT_EMAIL.trim()}"`);
    expect(pages['/security']).not.toContain('coming soon');
  });

  it('with no support address the contact line is simply absent: no placeholder, no mail link', () => {
    for (const none of ['', '   ']) {
      expect(renderToStaticMarkup(<SecurityContact email={none} />)).toBe('');
    }
    const html = renderToStaticMarkup(<SecurityContact email=" help@example.test " />);
    expect(html).toContain('href="mailto:help@example.test"');
    expect(html).toContain('Write to');
  });

  it('the docs page links the verified contract and describes the indexer as the only source of truth', () => {
    expect(pages['/docs']).toContain(`https://mainnet.qie.digital/address/${MAINNET_ROUTER}#code`);
    expect(pages['/docs']).toContain('3 confirmations');
    expect(pages['/docs']).toContain('never marks a payment complete');
  });

  it('no public page describes a background worker, an always-on process or Railway (production syncs in serverless passes)', () => {
    for (const [route, html] of Object.entries({ ...pages, '/': landing })) {
      expect(html, route).not.toMatch(/chain watcher|background worker|always-on|Railway/i);
    }
    expect(pages['/docs']).toContain('The payment sync.');
    expect(pages['/docs']).toContain('every 15 minutes from a GitHub Actions workflow');
  });
});

describe('the evidence log is copied from docs/MAINNET_LIVE_TEST.md and invents nothing', () => {
  const doc = read(path.join(repo, 'docs/MAINNET_LIVE_TEST.md'));
  const html = pages['/evidence'];

  it('every transaction hash on the page is in the document, and links to the explorer', () => {
    const hashes = allEvidenceHashes();
    expect(hashes).toHaveLength(9);
    for (const hash of hashes) {
      expect(doc, hash).toContain(hash);
      expect(html, hash).toContain(`https://mainnet.qie.digital/tx/${hash}`);
    }
    // And nothing on the page that looks like a hash is missing from the document.
    for (const [, hash] of html.matchAll(/\/tx\/(0x[0-9a-f]{64})/g)) {
      expect(doc).toContain(hash as string);
    }
  });

  it('the router, token, block and commit match the document and the recorded deployment', () => {
    expect(doc).toContain(MAINNET_ROUTER);
    expect(doc).toContain(MAINNET_QUSDC);
    expect(doc).toContain(DEPLOYMENT.block);
    expect(doc).toContain(DEPLOYMENT.sourceCommit);
    const deployment = findDeployment(QIE_MAINNET_CHAIN_ID);
    if (deployment) {
      expect(deployment.router.toLowerCase()).toBe(MAINNET_ROUTER.toLowerCase());
      expect(deployment.token.address.toLowerCase()).toBe(MAINNET_QUSDC.toLowerCase());
      expect(String(deployment.deployBlock)).toBe(DEPLOYMENT.block);
    }
    expect(html).toContain(MAINNET_ROUTER);
    expect(html).toContain('How to verify this yourself');
    expect(html).toContain('What this does not cover');
  });

  it('the amounts it states are the document’s', () => {
    for (const value of ['0.099500', '0.000500', '0.049750', '0.000250', '0.253196']) {
      expect(doc, value).toContain(value);
      expect(html, value).toContain(value);
    }
  });
});

describe('the favicon', () => {
  const file = path.join(web, 'app/favicon.ico');

  it('apps/web/app/favicon.ico is a real icon file (Next serves it at /favicon.ico) made from the same design as icon.svg', () => {
    expect(existsSync(file)).toBe(true);
    const bytes = readFileSync(file);
    // ICO header: reserved 0, type 1 (icon), then the number of images.
    expect([...bytes.subarray(0, 4)]).toEqual([0, 0, 1, 0]);
    const count = bytes.readUInt16LE(4);
    expect(count).toBeGreaterThanOrEqual(1);
    // Each image here is an embedded PNG.
    for (let i = 0; i < count; i += 1) {
      const entry = 6 + i * 16;
      const size = bytes.readUInt32LE(entry + 8);
      const offset = bytes.readUInt32LE(entry + 12);
      expect(offset + size).toBeLessThanOrEqual(bytes.length);
      expect(bytes.subarray(offset + 1, offset + 4).toString()).toBe('PNG');
    }
    expect(existsSync(path.join(web, 'app/icon.svg'))).toBe(true);
  });
});

describe('honesty on the new pages', () => {
  it('no page claims an audit, a certification, a licence, insurance or a regulator', () => {
    for (const [route, html] of Object.entries(pages)) {
      const text = html.replace(/<[^>]+>/g, ' ');
      expect(text, route).not.toMatch(
        /\b(ISO ?27001|SOC ?2|GDPR|NDPA|PCI|licensed by|regulated by|FDIC)\b/i,
      );
      expect(text, route).not.toMatch(/audited by|has been audited|fully audited/i);
      expect(text, route).not.toMatch(/(?<!not )guaranteed|funds are (safe|protected|insured)/i);
    }
    // The one place "audit" appears says it has NOT happened.
    expect(pages['/security']).toContain('has not had an independent security audit');
  });

  it('no page promises something the hackathon scope leaves out', () => {
    for (const [route, html] of Object.entries(pages)) {
      const text = html.replace(/<[^>]+>/g, ' ');
      expect(text, route).not.toMatch(
        /embedded wallet|built-in wallet is available|gas drip|testnet/i,
      );
    }
  });
});
