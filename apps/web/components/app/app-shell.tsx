'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { Logo } from '@/components/brand/logo';
import { ButtonLink } from '@/components/ui/button-link';
import { Drawer } from '@/components/ui/modal';
import { isActive, NAV_ITEMS } from './nav';
import { OrgSwitcher } from './org-switcher';
import type { OrgOption } from './org-switcher';
import { UserMenu } from './user-menu';

/**
 * AppShell (DESIGN_SYSTEM §3): a dark brand sidebar (the active item is a brand-600 pill), a top header with the
 * organization switcher and user menu, and the page content at max 1200px. Below 1024px the sidebar becomes a
 * left sheet opened from the menu button. Only the core /app routes are listed (HACKATHON_SCOPE.md).
 */
export function AppShell({
  user,
  orgs,
  activeOrgId,
  children,
  interactive = true,
  pathnameOverride,
}: {
  user: { name: string; email: string };
  orgs: OrgOption[];
  activeOrgId: string | null;
  children: ReactNode;
  /** False in the design showcase: nothing talks to the API. */
  interactive?: boolean;
  /** The showcase lives at /app/_design, which no nav item matches; it can pin one for the screenshot. */
  pathnameOverride?: string;
}) {
  const livePathname = usePathname();
  const pathname = pathnameOverride ?? livePathname;
  const [menuOpen, setMenuOpen] = useState(false);
  const active = orgs.find((o) => o.id === activeOrgId) ?? null;

  const nav = (tone: 'dark' | 'light') => (
    <nav aria-label="Main">
      <ul className="space-y-1">
        {NAV_ITEMS.map((item) => {
          const current = isActive(pathname, item.href);
          const base = 'flex items-center gap-3 rounded-md px-3 py-2.5 text-body font-medium';
          const look = current
            ? 'bg-brand-600 text-text-inverse'
            : tone === 'dark'
              ? 'text-brand-100 hover:bg-white/10'
              : 'text-text hover:bg-surface-2';
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                aria-current={current ? 'page' : undefined}
                onClick={() => setMenuOpen(false)}
                className={`${base} ${look}`}
              >
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  className="size-5 shrink-0"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d={item.icon} />
                </svg>
                {item.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );

  return (
    <div className="min-h-screen lg:pl-sidebar">
      <aside className="fixed inset-y-0 left-0 hidden w-sidebar flex-col gap-8 bg-brand-900 px-4 py-6 lg:flex">
        <Link href="/app" aria-label="Tidewire overview" className="px-3">
          <Logo tone="light" />
        </Link>
        {nav('dark')}
      </aside>

      <Drawer open={menuOpen} onClose={() => setMenuOpen(false)} title="Menu" side="left">
        {nav('light')}
      </Drawer>

      <header className="sticky top-0 z-20 flex h-header items-center gap-2 border-b border-border bg-surface px-4 lg:px-8">
        <button
          type="button"
          onClick={() => setMenuOpen(true)}
          aria-label="Open menu"
          className="flex size-10 items-center justify-center rounded-md text-text hover:bg-surface-2 lg:hidden"
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            className="size-5"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          >
            <path d="M4 7h16M4 12h16M4 17h16" />
          </svg>
        </button>
        <OrgSwitcher active={active} orgs={orgs} interactive={interactive} />
        <div className="ml-auto flex items-center gap-2">
          <ButtonLink href="/app/payments/new" size="sm" className="hidden sm:inline-flex">
            Send payment
          </ButtonLink>
          <UserMenu
            name={user.name}
            email={user.email}
            role={active?.role ?? null}
            interactive={interactive}
          />
        </div>
      </header>

      <main id="main" className="mx-auto w-full max-w-content px-4 py-8 lg:px-8">
        {children}
      </main>
    </div>
  );
}
