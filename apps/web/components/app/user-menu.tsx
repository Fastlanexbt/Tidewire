'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Popover } from '@/components/ui/popover';
import { SignOutButton } from '@/components/sign-out-button';
import { api, errorMessage } from '@/lib/api-client';

/** One of the person's accounts (an Individual or a Business), for the account menu's switcher. */
export interface AccountOption {
  id: string;
  name: string;
  type: 'INDIVIDUAL' | 'BUSINESS' | 'GLOBAL';
  active: boolean;
}

/**
 * The signed-in person: the avatar (initials) opens a menu with their name, their email and "Sign out". The menu is the shared
 * overlay (components/ui/popover.tsx), the same one the wallet chip uses, so both app shells behave alike.
 */
export function UserMenu({
  name,
  email,
  interactive = true,
  accounts,
}: {
  name: string;
  email: string;
  interactive?: boolean;
  /** All the person's accounts. With two or more, the menu lists them to switch; with no Business, it offers to add one. */
  accounts?: AccountOption[];
  /** Kept so existing callers compile; the menu no longer shows a role. */
  role?: string | null;
}) {
  const initials =
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part.slice(0, 1).toUpperCase())
      .join('') || '?';
  return (
    <Popover
      label="account menu"
      align="right"
      trigger={
        <span className="flex items-center gap-2">
          <span
            aria-hidden="true"
            className="flex size-7 items-center justify-center rounded-full bg-brand-600 text-caption font-semibold text-text-inverse"
          >
            {initials}
          </span>
          {/* Always in the accessible name; only drawn beside the initials from the sm breakpoint up. */}
          <span className="sr-only sm:not-sr-only sm:max-w-32 sm:truncate">{name}</span>
        </span>
      }
    >
      {(close) => (
        <div className="space-y-1">
          <div className="px-3 py-2">
            <p className="break-words font-medium text-text">{name}</p>
            <p className="break-all text-caption text-text-muted">{email}</p>
          </div>
          {interactive && accounts ? <AccountSwitcher accounts={accounts} close={close} /> : null}
          <div className="border-t border-border pt-2">
            {interactive ? (
              <SignOutButton fullWidth />
            ) : (
              <p className="px-3 py-2 text-caption text-text-muted">
                Sign out is disabled in the showcase.
              </p>
            )}
          </div>
        </div>
      )}
    </Popover>
  );
}

const TYPE_LABEL = { INDIVIDUAL: 'Individual', BUSINESS: 'Business', GLOBAL: 'Global' } as const;
const ROW =
  'flex min-h-11 w-full items-center justify-between gap-3 rounded-input px-3 py-2 text-left text-body font-medium text-text hover:bg-surface-2 focus-visible:bg-surface-2 disabled:opacity-60';

/** "Switch account" (two or more accounts) and "Add a Business account" (none yet). Switching lands on the other account's home. */
function AccountSwitcher({ accounts, close }: { accounts: AccountOption[]; close: () => void }) {
  const router = useRouter();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const hasBusiness = accounts.some((a) => a.type !== 'INDIVIDUAL');

  async function switchTo(id: string) {
    setBusyId(id);
    setError(null);
    try {
      await api.post('/api/v1/me/active-org', { orgId: id });
      close();
      router.replace('/continue'); // the home of the account just chosen
      router.refresh();
    } catch (e) {
      setError(errorMessage(e));
      setBusyId(null);
    }
  }

  if (accounts.length < 2 && hasBusiness) return null;
  return (
    <div className="border-t border-border pt-2">
      {accounts.length > 1 ? (
        <>
          <p className="t-caption px-3 py-1 text-text-muted">Switch account</p>
          <ul className="space-y-0.5">
            {accounts.map((a) => (
              <li key={a.id}>
                <button
                  type="button"
                  aria-current={a.active ? 'true' : undefined}
                  disabled={busyId !== null}
                  onClick={() => (a.active ? close() : void switchTo(a.id))}
                  className={ROW}
                >
                  <span className="truncate">{a.name}</span>
                  <span className="shrink-0 text-caption text-text-muted">
                    {a.active ? 'Current' : TYPE_LABEL[a.type]}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {error ? (
            <p role="alert" className="px-3 py-1 text-caption text-danger-600">
              {error}
            </p>
          ) : null}
        </>
      ) : null}
      {hasBusiness ? null : (
        <Link href="/start?add=business" onClick={close} className={`${ROW} text-brand-600`}>
          Add a Business account
        </Link>
      )}
    </div>
  );
}
