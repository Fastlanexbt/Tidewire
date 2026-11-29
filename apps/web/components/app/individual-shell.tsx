'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { Logo } from '@/components/brand/logo';
import { individualSectionTitle, INDIVIDUAL_NAV_ITEMS } from './individual-nav';
import { isActive } from './nav';
import { NavIcon } from './nav-icon';
import { NetworkBanner } from './network-banner';
import { UserMenu } from './user-menu';
import type { AccountOption } from './user-menu';
import { WalletChip } from './wallet-chip';

/**
 * The Individual's shell: the same frame as the Business AppShell, with the Individual's own navigation. From lg up: a
 * fixed sidebar and a top bar (section title, wallet chip, account menu). Below lg: a bottom tab bar (the same pattern
 * as the Business app, so one habit works for both) and a slim top bar; the bar respects the phone's home indicator.
 */
export function IndividualShell({
  user,
  handle,
  accounts,
  children,
}: {
  user: { name: string; email: string };
  /** The person's @handle (without the @): the top row of Home shows it on the left. */
  handle?: string | null;
  /** The person's accounts, for the account menu. */
  accounts?: AccountOption[];
  children: ReactNode;
}) {
  const pathname = usePathname();
  const onHome = pathname === '/home';
  return (
    <div className="min-h-screen lg:pl-sidebar">
      <aside className="fixed inset-y-0 left-0 hidden w-sidebar flex-col gap-6 border-r border-border bg-surface px-4 py-5 lg:flex">
        <Link href="/home" aria-label="Tidewire home" className="px-2">
          <Logo />
        </Link>
        <nav aria-label="Main">
          <ul className="space-y-1">
            {INDIVIDUAL_NAV_ITEMS.map((item) => {
              const current = isActive(pathname, item.href);
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    aria-current={current ? 'page' : undefined}
                    className={`flex min-h-11 items-center gap-3 rounded-full px-3.5 py-2.5 text-body font-medium transition-colors duration-150 ${
                      current
                        ? 'bg-brand-50 text-brand-700'
                        : 'text-text hover:bg-surface-2 focus-visible:bg-surface-2'
                    }`}
                  >
                    <NavIcon path={item.icon} />
                    {item.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
        <p className="mt-auto px-2 text-caption text-text-muted">
          Non-custodial. Only you can approve payments; Tidewire never holds your funds.
        </p>
      </aside>

      <header className="sticky top-0 z-20 flex h-header items-center gap-3 border-b border-border bg-bg px-4 md:px-6 lg:px-8">
        {onHome && handle ? (
          // The top row of Home: the @handle on the left (it is the page's heading), the wallet and account menus on the right.
          <h1 className="min-w-0 flex-1 truncate text-h2 font-semibold text-text">@{handle}</h1>
        ) : (
          <>
            <Link
              href="/home"
              aria-label="Tidewire home"
              className="inline-flex min-h-11 min-w-11 shrink-0 items-center lg:hidden"
            >
              <Logo className="!text-body-lg" iconOnlyOnPhone />
            </Link>
            <p className="t-eyebrow hidden truncate text-text-muted lg:block">
              {individualSectionTitle(pathname)}
            </p>
          </>
        )}
        <div className="ml-auto flex shrink-0 items-center gap-1.5 sm:gap-2">
          <WalletChip />
          <UserMenu name={user.name} email={user.email} interactive accounts={accounts} />
        </div>
      </header>
      <NetworkBanner />

      <main
        id="main"
        className="mx-auto w-full max-w-content px-4 pb-28 pt-6 md:px-6 md:pt-8 lg:px-8 lg:pb-12 lg:pt-10"
      >
        {children}
      </main>

      <nav
        aria-label="Main"
        className="tw-tabbar tw-no-print fixed inset-x-0 bottom-0 z-30 border-t border-border bg-surface lg:hidden"
      >
        <ul className="mx-auto grid max-w-md grid-cols-5">
          {INDIVIDUAL_NAV_ITEMS.map((item) => {
            const current = isActive(pathname, item.href);
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  aria-current={current ? 'page' : undefined}
                  className={`flex h-16 flex-col items-center justify-center gap-1 text-[11px] ${
                    current ? 'font-bold text-brand-700' : 'font-medium text-text-muted'
                  }`}
                >
                  <span
                    className={`flex h-7 w-12 items-center justify-center rounded-full transition-colors duration-150 ${
                      current ? 'bg-brand-50' : ''
                    }`}
                  >
                    <NavIcon path={item.icon} filled={current} />
                  </span>
                  {item.label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </div>
  );
}
