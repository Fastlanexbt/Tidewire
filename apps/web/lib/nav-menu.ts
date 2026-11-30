/**
 * What the public nav points at, and the one rule for when the phone menu is open. Plain data and functions (no React),
 * so tests can check every link and the open/close rule without a browser.
 */

/** The landing sections the nav points at, in page order. The ids are on the landing sections. */
export const NAV_SECTIONS = [
  { id: 'problem', label: 'The problem' },
  { id: 'how-it-works', label: 'How it works' },
  { id: 'features', label: 'Features' },
  { id: 'individual', label: 'For individuals' },
  { id: 'faq', label: 'FAQ' },
] as const;

/** Every section id on the landing page that any public link may point at (checked against the page in a test). */
export const LANDING_SECTION_IDS = [
  'top',
  ...NAV_SECTIONS.map((section) => section.id),
  'control',
  'fees',
  'built-for',
  'built-on-qie',
] as const;

/** The two content pages the phone menu lists after the sections. */
export const NAV_PAGES = [
  { href: '/docs', label: 'Docs' },
  { href: '/evidence', label: 'Evidence' },
] as const;

export type MenuLink = { href: string; label: string; section?: string };

/**
 * The stacked links of the phone menu. On the landing page a section link is a plain `#id` (the page scrolls); on every
 * other page it is `/#id` (it goes home first).
 */
export function menuLinks(onLanding: boolean): MenuLink[] {
  return [
    ...NAV_SECTIONS.map((section) => ({
      href: `${onLanding ? '' : '/'}#${section.id}`,
      label: section.label,
      section: section.id,
    })),
    ...NAV_PAGES,
  ];
}
