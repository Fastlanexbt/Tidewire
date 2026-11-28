'use client';

import { Popover } from '@/components/ui/popover';
import { SignOutButton } from '@/components/sign-out-button';

/** The signed-in person: initials, name, email and role in the active organization, and Sign out. */
export function UserMenu({
  name,
  email,
  role,
  interactive = true,
}: {
  name: string;
  email: string;
  role: string | null;
  interactive?: boolean;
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
      sheetOnPhone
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
      <div className="space-y-3 p-2">
        <div>
          <p className="font-medium text-text">{name}</p>
          <p className="break-all text-caption text-text-muted">{email}</p>
          {role ? (
            <p className="mt-1 text-caption text-text-muted">Role: {role.toLowerCase()}</p>
          ) : null}
        </div>
        {interactive ? (
          <SignOutButton />
        ) : (
          <p className="text-caption text-text-muted">Sign out is disabled in the showcase.</p>
        )}
      </div>
    </Popover>
  );
}
