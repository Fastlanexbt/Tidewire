import type { NavItem } from './nav';

/**
 * The Individual's navigation: only pages that exist. Home is the wallet home; Send, Receive and Swap are the three things
 * a wallet does; History lists what they sent, received and requested (docs/HACKATHON_SCOPE.md §3).
 */
export const INDIVIDUAL_NAV_ITEMS: readonly NavItem[] = [
  { href: '/home', label: 'Home', icon: 'M3 11l9-8 9 8M5 10v10h5v-6h4v6h5V10' },
  { href: '/send', label: 'Send', icon: 'M4 12l16-8-6 16-3-7z' },
  { href: '/receive', label: 'Receive', icon: 'M12 4v11M7 11l5 5 5-5M5 20h14' },
  { href: '/swap', label: 'Swap', icon: 'M7 7h13M16 3l4 4-4 4M17 17H4M8 13l-4 4 4 4' },
  {
    href: '/app/history',
    label: 'History',
    icon: 'M12 7v5l3 2M21 12a9 9 0 1 1-3-6.7M21 4v5h-5',
  },
];

export function individualSectionTitle(pathname: string): string {
  return (
    INDIVIDUAL_NAV_ITEMS.find((i) => pathname === i.href || pathname.startsWith(`${i.href}/`))
      ?.label ?? 'Tidewire'
  );
}
