import Link from 'next/link';
import type { ReactNode } from 'react';
import { NavIcon } from './nav-icon';

/**
 * The list style of the Individual pages: rows on the page with thin dividers, no boxes around them. A row is an icon in a
 * circle, a title with a subtitle, and a chevron when it opens something; every row is 44px or taller.
 */

export function RowList({ children, label }: { children: ReactNode; label?: string }) {
  return (
    <ul aria-label={label} className="divide-y divide-border border-y border-border">
      {children}
    </ul>
  );
}

export function IconCircle({ path }: { path: string }) {
  return (
    <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-brand-50 text-brand-700">
      <NavIcon path={path} />
    </span>
  );
}

const Chevron = () => (
  <svg
    aria-hidden="true"
    viewBox="0 0 24 24"
    className="size-5 shrink-0 text-text-muted"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="M9 5l7 7-7 7" />
  </svg>
);

/** A row that opens another page. */
export function LinkRow({
  href,
  icon,
  title,
  subtitle,
}: {
  href: string;
  icon: string;
  title: string;
  subtitle: string;
}) {
  return (
    <li>
      <Link
        href={href}
        className="flex min-h-16 items-center gap-4 py-3 hover:bg-surface-2/60 focus-visible:bg-surface-2/60"
      >
        <IconCircle path={icon} />
        <span className="min-w-0 flex-1">
          <span className="block font-medium text-text">{title}</span>
          <span className="block text-caption text-text-muted">{subtitle}</span>
        </span>
        <Chevron />
      </Link>
    </li>
  );
}

/** A row that states a fact: a label on the left, the value on the right. */
export function InfoRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <li className="flex min-h-14 items-center justify-between gap-4 py-3">
      <span className="text-body text-text-muted">{label}</span>
      <span className="min-w-0 text-right text-body font-medium text-text">{children}</span>
    </li>
  );
}
