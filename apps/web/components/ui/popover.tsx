'use client';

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
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (root.current && !root.current.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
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

  const close = () => setOpen(false);
  return (
    <div ref={root} className="relative">
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => setOpen((v) => !v)}
        className={`inline-flex h-10 items-center gap-2 rounded-md px-3 text-body font-medium text-text hover:bg-surface-2 ${triggerClassName}`}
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
          className={`absolute top-full z-30 mt-2 min-w-64 rounded-lg border border-border bg-surface p-2 shadow-md ${
            align === 'right' ? 'right-0' : 'left-0'
          }`}
        >
          {typeof children === 'function' ? children(close) : children}
        </div>
      ) : null}
    </div>
  );
}
