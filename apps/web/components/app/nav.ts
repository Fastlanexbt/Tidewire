/**
 * The sidebar: ONLY the core /app routes of docs/HACKATHON_SCOPE.md. Team, Treasury, Reports, Customers,
 * Notifications and Settings are after the hackathon, so they have no entry here (apps/web/test/shell.test.ts
 * fails if one appears). `/app/payments/new` and `/app/invoices/new` are reached from the buttons on their lists
 * and from the header, not from the menu.
 */
export interface NavItem {
  href: string;
  label: string;
  /** SVG path data for a 24x24 outline icon. */
  icon: string;
}

export const NAV_ITEMS: readonly NavItem[] = [
  { href: '/app', label: 'Overview', icon: 'M4 13h6V4H4v9zm10 7h6V4h-6v16zM4 20h6v-4H4v4z' },
  { href: '/app/payments', label: 'Payments', icon: 'M4 7h16M4 12h16M4 17h10' },
  {
    href: '/app/batches',
    label: 'Batch payouts',
    icon: 'M5 6h14M5 12h14M5 18h14M9 3v6M15 9v6M9 15v6',
  },
  {
    href: '/app/recipients',
    label: 'Recipients',
    icon: 'M16 20v-1.5a3.5 3.5 0 0 0-3.5-3.5h-5A3.5 3.5 0 0 0 4 18.5V20M10 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM20 20v-1.5a3.5 3.5 0 0 0-2.5-3.35M15.5 4.2a3.5 3.5 0 0 1 0 6.6',
  },
  {
    href: '/app/invoices',
    label: 'Invoices',
    icon: 'M7 3h8l4 4v14H7zM15 3v4h4M10 12h6M10 16h6',
  },
  {
    href: '/app/links',
    label: 'Payment links',
    icon: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
  },
  { href: '/app/swap', label: 'Swap', icon: 'M7 7h13M16 3l4 4-4 4M17 17H4M8 13l-4 4 4 4' },
];

/** The four destinations that get a slot in the phone's bottom tab bar; everything else is under "More". */
export const TAB_HREFS = ['/app', '/app/payments', '/app/invoices', '/app/links'] as const;
const TAB_LABELS: Record<string, string> = {
  '/app': 'Overview',
  '/app/payments': 'Payments',
  '/app/invoices': 'Invoices',
  '/app/links': 'Links',
};
export const TAB_ITEMS = TAB_HREFS.map((href) => {
  const item = NAV_ITEMS.find((i) => i.href === href) as NavItem;
  return { ...item, label: TAB_LABELS[href] ?? item.label };
});
export const MORE_ITEMS = NAV_ITEMS.filter(
  (i) => !(TAB_HREFS as readonly string[]).includes(i.href),
);

/** The name of the section a path belongs to, for the top bar ("Payments", "Send payment", "New invoice"). */
export function sectionTitle(pathname: string): string {
  if (pathname === '/app/payments/new') return 'Send payment';
  if (pathname === '/app/invoices/new') return 'New invoice';
  const item = NAV_ITEMS.find((i) => isActive(pathname, i.href) && i.href !== '/app');
  if (item) return item.label;
  return pathname === '/app' ? 'Overview' : 'Tidewire';
}

/** `/app` is active only on itself; every other item is active on its own pages and their children. */
export function isActive(pathname: string, href: string): boolean {
  if (href === '/app') return pathname === '/app';
  return pathname === href || pathname.startsWith(`${href}/`);
}
