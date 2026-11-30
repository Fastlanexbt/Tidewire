import { QIE_WALLET_URL } from '@/lib/wallet/connectors';
import { REPO_URL, SUPPORT_EMAIL } from '@/lib/brand';

/**
 * Everything the footer shows, in ONE place: the tagline, the three link columns and the bottom bar. Adding or moving a
 * link is an edit here and nowhere else. `apps/web/test/footer.test.ts` checks that every internal link points at a real
 * route or a real section id and that no href is empty.
 */

export type FooterLink = {
  label: string;
  href: string;
  /** Opens another site in a new tab. */
  external?: boolean;
};

export type FooterColumn = { heading: string; links: readonly FooterLink[] };

export const FOOTER_TAGLINE = 'A payments app built on QIE: invoice, send and get paid in QUSDC.';

export const FOOTER_COPYRIGHT = '© 2026 Tidewire.';

/** The wording the product requirements fix (PRD §9): the most important sentence about what Tidewire is and is not. */
export const FOOTER_DISCLAIMER =
  'Tidewire is non-custodial software. Payments move directly between wallets on QIE Blockchain. Tidewire does not hold funds or provide banking services.';

/**
 * "Report a problem" opens a mail window when SUPPORT_EMAIL is set; otherwise it opens the instructions on the Security
 * page (what to include in a report), which then show no contact line.
 */
export function reportProblemHref(email: string = SUPPORT_EMAIL): string {
  const trimmed = email.trim();
  return trimmed ? `mailto:${trimmed}` : '/security#report';
}

/** The GitHub link in the bottom bar, or null while REPO_URL is empty (no icon is drawn then). */
export function repoHref(url: string = REPO_URL): string | null {
  const trimmed = url.trim();
  return trimmed ? trimmed : null;
}

/** Section links use `/#id` so they work from the landing page and from every other page. */
export function footerColumns(): readonly FooterColumn[] {
  return [
    {
      heading: 'Product',
      links: [
        { label: 'How it works', href: '/#how-it-works' },
        { label: 'Features', href: '/#features' },
        { label: 'For individuals', href: '/#individual' },
        { label: 'What you control', href: '/#control' },
        { label: 'FAQ', href: '/#faq' },
      ],
    },
    {
      heading: 'Resources',
      links: [
        { label: 'Docs', href: '/docs' },
        { label: 'Evidence log', href: '/evidence' },
        { label: 'Fees', href: '/#fees' },
        { label: 'Get QIE Wallet', href: QIE_WALLET_URL, external: true },
      ],
    },
    {
      heading: 'Company',
      links: [
        { label: 'Security', href: '/security' },
        { label: 'Privacy policy', href: '/privacy' },
        { label: 'Terms', href: '/terms' },
        { label: 'Report a problem', href: reportProblemHref() },
      ],
    },
  ];
}

/** The routes the new public pages live at; the footer test checks each one has a page file. */
export const PUBLIC_PAGE_ROUTES = [
  '/docs',
  '/evidence',
  '/security',
  '/privacy',
  '/terms',
] as const;
