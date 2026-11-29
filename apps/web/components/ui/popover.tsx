'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';

/**
 * A disclosure popover for header menus (organization switcher, user menu). It is a button that shows and hides a
 * panel of ordinary links and buttons, which keeps keyboard use simple: Tab moves through the panel, Escape closes
 * it and returns focus to the trigger, and so does a click outside. `children` may be a function that receives
 * `close`, so an item can close the panel after it acts.
 */
export function Popover({
  label,
  trigger,
  children,
  align = 'left',
  triggerClassName = '',
  sheetOnPhone = false,
}: {
  /**
   * What the button does ("switch organization"). It is read after the visible text, so the accessible name always
   * contains the visible name (WCAG 2.5.3 "label in name") instead of replacing it.
   */
  label: string;
  trigger: ReactNode;
  children: ReactNode | ((close: () => void) => ReactNode);
  align?: 'left' | 'right';
  triggerClassName?: string;
  /** Below 640px, open as a sheet above the bottom tab bar instead of a dropdown under the trigger (the app shell only). */
  sheetOnPhone?: boolean;
}) {
  // The panel stores the page it was opened on, so going to another page closes it (no effect, no extra state).
  const pathname = usePathname() ?? '';
  const [openedOn, setOpenedOn] = useState<string | null>(null);
  const open = openedOn === pathname;
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (root.current && !root.current.contains(event.target as Node)) setOpenedOn(null);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpenedOn(null);
        button.current?.focus();
      }
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const close = () => setOpenedOn(null);
  return (
    <div ref={root} className="relative">
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => setOpenedOn(open ? null : pathname)}
        className={`inline-flex h-11 items-center gap-1.5 rounded-full px-2.5 text-body font-medium text-text hover:bg-surface-2 sm:gap-2 sm:px-3 ${triggerClassName}`}
      >
        {trigger}
        <span className="sr-only">, {label}</span>
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          className="size-4 text-text-muted"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
        >
          <path d="M6 9l6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {open ? (
        <div
          id={panelId}
          // z-50 keeps it above the page, the tab bar and the banner; the width clamp keeps it on a 320px screen.
          // With `sheetOnPhone` it becomes a sheet above the bottom tab bar below 640px, so it never covers the page heading.
          className={`absolute top-full z-50 mt-2 w-max min-w-64 max-w-[calc(100vw-2rem)] rounded-card border border-border bg-surface p-2 shadow-md ${
            align === 'right' ? 'right-0' : 'left-0'
          } ${
            sheetOnPhone
              ? 'max-sm:fixed max-sm:inset-x-4 max-sm:top-auto max-sm:bottom-[calc(5rem+env(safe-area-inset-bottom))] max-sm:mt-0 max-sm:w-auto max-sm:min-w-0 max-sm:max-w-none max-sm:shadow-lg'
              : ''
          }`}
        >
          {typeof children === 'function' ? children(close) : children}
        </div>
      ) : null}
    </div>
  );
}
