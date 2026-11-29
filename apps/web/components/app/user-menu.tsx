'use client';

import { Popover } from '@/components/ui/popover';
import { SignOutButton } from '@/components/sign-out-button';

/**
 * The signed-in person: the avatar (initials) opens a menu with their name, their email and "Sign out". The menu is the shared
 * overlay (components/ui/popover.tsx), the same one the wallet chip uses, so both app shells behave alike.
 */
export function UserMenu({
  name,
  email,
  interactive = true,
}: {
  name: string;
  email: string;
  interactive?: boolean;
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
      <div className="space-y-1">
        <div className="px-3 py-2">
          <p className="break-words font-medium text-text">{name}</p>
          <p className="break-all text-caption text-text-muted">{email}</p>
        </div>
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
    </Popover>
  );
}
