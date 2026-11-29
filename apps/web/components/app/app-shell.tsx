'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { Logo } from '@/components/brand/logo';
import { ButtonLink } from '@/components/ui/button-link';
import { Drawer } from '@/components/ui/modal';
import { isActive, MORE_ITEMS, NAV_ITEMS, sectionTitle, TAB_ITEMS } from './nav';
import type { NavItem } from './nav';
import { NavIcon } from './nav-icon';
import { NetworkBanner } from './network-banner';
import { OrgSwitcher } from './org-switcher';
import type { OrgOption } from './org-switcher';
import { UserMenu } from './user-menu';
import type { AccountOption } from './user-menu';
import { WalletChip } from './wallet-chip';

/**
 * AppShell (DESIGN_SYSTEM §3, reskin phase 2). Desktop: a flat white sidebar (logo, organization switcher, nav with the
 * current item as a light pill) and a top bar (section title, wallet chip with network badge, user menu). Phone: the
 * sidebar becomes a bottom tab bar for the four most-used destinations plus a "More" sheet, and the top bar shrinks to
 * logo, wallet chip and account menu. Only the core /app routes are listed (HACKATHON_SCOPE.md). Flat: no glass, no photos.
 */

const Icon = NavIcon;

function SideLink({
  item,
  current,
  onNavigate,
}: {
  item: NavItem;
  current: boolean;
  onNavigate?: () => void;
}) {
  return (
    <Link
      href={item.href}
      aria-current={current ? 'page' : undefined}
      onClick={onNavigate}
      className={`flex items-center gap-3 rounded-full px-3.5 py-2.5 text-body font-medium transition-colors duration-150 ${
        current
          ? 'bg-brand-50 text-brand-700'
          : 'text-text hover:bg-surface-2 focus-visible:bg-surface-2'
      }`}
    >
      <Icon path={item.icon} />
      {item.label}
    </Link>
  );
}

export function AppShell({
  user,
  orgs,
  activeOrgId,
  accounts,
  children,
  interactive = true,
  pathnameOverride,
}: {
  user: { name: string; email: string };
  orgs: OrgOption[];
  activeOrgId: string | null;
  /** All the person's accounts, for the account menu's switcher. */
  accounts?: AccountOption[];
  children: ReactNode;
  /** False in the design showcase: nothing talks to the API. */
  interactive?: boolean;
  /** The showcase lives at /app/_design, which no nav item matches; it can pin one for the screenshot. */
  pathnameOverride?: string;
}) {
  const livePathname = usePathname();
  const pathname = pathnameOverride ?? livePathname;
  const [moreOpen, setMoreOpen] = useState(false);
  const active = orgs.find((o) => o.id === activeOrgId) ?? null;
  const moreCurrent = MORE_ITEMS.some((i) => isActive(pathname, i.href));

  return (
    <div className="min-h-screen lg:pl-sidebar">
      <aside className="fixed inset-y-0 left-0 hidden w-sidebar flex-col gap-6 border-r border-border bg-surface px-4 py-5 lg:flex">
        <Link href="/app" aria-label="Tidewire overview" className="px-2">
          <Logo />
        </Link>
        <OrgSwitcher
          active={active}
          orgs={orgs}
          interactive={interactive}
          triggerClassName="!w-full !justify-between !rounded-card !border !border-border !bg-surface-2/60"
        />
        <nav aria-label="Main">
          <ul className="space-y-1">
            {NAV_ITEMS.map((item) => (
              <li key={item.href}>
                <SideLink item={item} current={isActive(pathname, item.href)} />
              </li>
            ))}
          </ul>
        </nav>
        <p className="mt-auto px-2 text-caption text-text-muted">
          Non-custodial. Only you can approve payments; Tidewire never holds your funds.
        </p>
      </aside>

      <header className="sticky top-0 z-20 flex h-header items-center gap-3 border-b border-border bg-bg px-4 lg:px-8">
        <Link
          href="/app"
          aria-label="Tidewire overview"
          className="inline-flex min-h-11 min-w-11 shrink-0 items-center lg:hidden"
        >
          <Logo className="!text-body-lg" iconOnlyOnPhone />
        </Link>
        <p className="t-eyebrow hidden truncate text-text-muted lg:block">
          {active ? `${active.name} / ` : ''}
          {sectionTitle(pathname)}
        </p>
        <div className="ml-auto flex min-w-0 items-center gap-1.5 sm:gap-2">
          {/* A wrapper hides it on phones: the button's own inline-flex would otherwise win over a `hidden` class. */}
          {/* Not on the Send payment page itself: the button would point at the page you are already on. */}
          {isActive(pathname, '/app/payments/new') ? null : (
            <span className="hidden md:inline-flex">
              <ButtonLink href="/app/payments/new" size="sm">
                Send payment
              </ButtonLink>
            </span>
          )}
          {interactive ? <WalletChip /> : null}
          <UserMenu
            name={user.name}
            email={user.email}
            interactive={interactive}
            accounts={accounts}
          />
        </div>
      </header>
      {interactive ? <NetworkBanner /> : null}

      <main
        id="main"
        className="mx-auto w-full max-w-content px-4 pb-28 pt-8 lg:px-8 lg:pb-12 lg:pt-10"
      >
        {children}
      </main>

      <nav
        aria-label="Main"
        className="tw-tabbar tw-no-print fixed inset-x-0 bottom-0 z-30 border-t border-border bg-surface lg:hidden"
      >
        <ul className="mx-auto grid max-w-md grid-cols-5">
          {TAB_ITEMS.map((item) => {
            const current = isActive(pathname, item.href);
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  aria-current={current ? 'page' : undefined}
                  className={`flex h-16 flex-col items-center justify-center gap-1 text-[11px] font-medium ${
                    current ? 'text-brand-700' : 'text-text-muted'
                  }`}
                >
                  <span
                    className={`flex h-7 w-12 items-center justify-center rounded-full transition-colors duration-150 ${
                      current ? 'bg-brand-50' : ''
                    }`}
                  >
                    <Icon path={item.icon} />
                  </span>
                  {item.label}
                </Link>
              </li>
            );
          })}
          <li>
            <button
              type="button"
              onClick={() => setMoreOpen(true)}
              aria-haspopup="dialog"
              className={`flex h-16 w-full flex-col items-center justify-center gap-1 text-[11px] font-medium ${
                moreCurrent ? 'text-brand-700' : 'text-text-muted'
              }`}
            >
              <span
                className={`flex h-7 w-12 items-center justify-center rounded-full ${moreCurrent ? 'bg-brand-50' : ''}`}
              >
                <Icon path="M5 12h.01M12 12h.01M19 12h.01" />
              </span>
              More
            </button>
          </li>
        </ul>
      </nav>

      <Drawer open={moreOpen} onClose={() => setMoreOpen(false)} title="More" side="bottom">
        <nav aria-label="More">
          <ul className="space-y-1">
            {MORE_ITEMS.map((item) => (
              <li key={item.href}>
                <SideLink
                  item={item}
                  current={isActive(pathname, item.href)}
                  onNavigate={() => setMoreOpen(false)}
                />
              </li>
            ))}
            <li>
              <SideLink
                item={{
                  href: '/app/payments/new',
                  label: 'Send payment',
                  icon: 'M4 12l16-8-6 16-3-7z',
                }}
                current={isActive(pathname, '/app/payments/new')}
                onNavigate={() => setMoreOpen(false)}
              />
            </li>
            <li>
              <SideLink
                item={{
                  href: '/app/invoices/new',
                  label: 'New invoice',
                  icon: 'M12 5v14M5 12h14',
                }}
                current={isActive(pathname, '/app/invoices/new')}
                onNavigate={() => setMoreOpen(false)}
              />
            </li>
          </ul>
        </nav>
      </Drawer>
    </div>
  );
}
