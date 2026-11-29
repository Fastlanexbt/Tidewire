'use client';

import { usePathname } from 'next/navigation';
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react';
import { createPortal } from 'react-dom';

/**
 * The ONE menu overlay of the whole app: the account menu, the wallet chip and the organization switcher (Individual, Business
 * and Global shells) and the public site's phone menu (the hamburger). Nothing else renders a menu inline; a new menu must
 * use this component.
 *
 * It is a button that opens a panel rendered through a PORTAL on <body> with `position: fixed`, positioned from the trigger's
 * bounding box, so it floats over the page and can never be pushed into the page flow, clipped by an ancestor or hidden behind
 * the sticky header or the bottom tab bar (z-index 70 / backdrop 60, above both).
 *
 *  - From 768px up: a popover directly under the trigger, 8px below it, aligned to the trigger's right edge (left edge with
 *    `align="left"`), 280 to 320px wide, kept inside the screen.
 *  - Below 768px: a sheet that drops from directly under the header, full width with 16px side margins, with a dim backdrop and a
 *    short slide-down (none with reduced motion).
 *  - It never overflows the screen: its height is capped to the room below its top edge and it scrolls inside.
 *  - It closes on an outside tap or click, Escape, a route change, and when an item is chosen (a link, or the `close` function
 *    handed to a function child). Focus moves into it when it opens, Tab stays inside while it is open, and focus goes back to
 *    the trigger when it closes.
 */

const MOBILE_QUERY = '(max-width: 767px)';
const GAP = 8;
const SIDE = 16;
const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

interface Placement {
  mobile: boolean;
  style: CSSProperties;
}

/** Where the panel goes, from the trigger's box and the screen. Pure of React so it is easy to reason about and to test. */
export function placeMenu(input: {
  trigger: { top: number; bottom: number; left: number; right: number };
  /** The bottom edge of the sticky header, when the trigger sits in one. */
  headerBottom: number | null;
  viewport: { width: number; height: number };
  align: 'left' | 'right';
}): Placement {
  const { trigger, viewport } = input;
  const mobile = viewport.width < 768;
  if (mobile) {
    const top = Math.round(input.headerBottom ?? trigger.bottom + GAP);
    return {
      mobile,
      style: {
        position: 'fixed',
        top,
        left: SIDE,
        right: SIDE,
        maxHeight: Math.max(160, viewport.height - top - SIDE),
      },
    };
  }
  const top = Math.round(trigger.bottom + GAP);
  const width = Math.min(320, viewport.width - 2 * SIDE);
  const left =
    input.align === 'right' ? Math.round(trigger.right - width) : Math.round(trigger.left);
  const clamped = Math.min(Math.max(SIDE / 2, left), viewport.width - width - SIDE / 2);
  return {
    mobile,
    style: {
      position: 'fixed',
      top,
      left: clamped,
      width,
      minWidth: Math.min(280, width),
      maxHeight: Math.max(160, viewport.height - top - SIDE),
    },
  };
}

export function Popover({
  label,
  trigger,
  children,
  align = 'left',
  triggerClassName = '',
  bare = false,
  triggerLabel,
  panelId: fixedPanelId,
}: {
  /**
   * What the button does ("switch organization"). It is read after the visible text, so the accessible name always
   * contains the visible name (WCAG 2.5.3 "label in name") instead of replacing it. It is also the panel's accessible name.
   */
  label: string;
  trigger: ReactNode;
  children: ReactNode | ((close: () => void) => ReactNode);
  align?: 'left' | 'right';
  triggerClassName?: string;
  /**
   * The trigger is the caller's own button (an icon such as the site's hamburger): no default look, no chevron, no hidden
   * label text. Pair it with `triggerLabel`, because an icon has no visible name.
   */
  bare?: boolean;
  /** The trigger's accessible name from its state ("Open menu" / "Close menu"). */
  triggerLabel?: (open: boolean) => string;
  /** A fixed id for the panel (for `aria-controls` hooks in tests); by default a generated one. */
  panelId?: string;
  /** Kept so existing callers compile: every menu is now a phone sheet. */
  sheetOnPhone?: boolean;
}) {
  // The panel stores the page it was opened on, so going to another page closes it (no effect, no extra state).
  const pathname = usePathname() ?? '';
  const [openedOn, setOpenedOn] = useState<string | null>(null);
  const open = openedOn === pathname;
  const [placement, setPlacement] = useState<Placement | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const generatedId = useId();
  const panelId = fixedPanelId ?? generatedId;

  const close = useCallback(() => setOpenedOn(null), []);

  const measure = useCallback(() => {
    const el = button.current;
    if (!el) return;
    // A trigger that is hidden (the hamburger once the screen is wider than a phone) has nothing to anchor to: close.
    if (el.getClientRects().length === 0) {
      setOpenedOn(null);
      return;
    }
    // The sheet drops from under the bar the trigger sits in: the sticky <header>, or any element marked
    // `data-menu-anchor` (the public site's floating pill, with `data-menu-gap` for the space under it).
    const bar = el.closest<HTMLElement>('[data-menu-anchor], header');
    setPlacement(
      placeMenu({
        trigger: el.getBoundingClientRect(),
        headerBottom: bar
          ? bar.getBoundingClientRect().bottom + Number(bar.dataset.menuGap ?? 0)
          : null,
        viewport: { width: window.innerWidth, height: window.innerHeight },
        align,
      }),
    );
  }, [align]);

  // Measure before the browser paints (no flash at the wrong place) and again when the screen changes.
  useLayoutEffect(() => {
    if (!open) return;
    measure();
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    const query = window.matchMedia(MOBILE_QUERY);
    query.addEventListener('change', measure);
    return () => {
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
      query.removeEventListener('change', measure);
    };
  }, [open, measure]);

  // The panel exists only once it has been measured, so focus must wait for that (not just for `open`): with `open` alone the
  // effect ran while the panel was still absent, focus stayed on the trigger and Tab was not trapped.
  const shown = open && placement !== null;

  // Focus goes into the panel when it opens and back to the trigger when it closes; Escape and an outside press close it.
  useEffect(() => {
    if (!shown) return;
    const trig = button.current;
    const first = panel.current?.querySelector<HTMLElement>(FOCUSABLE);
    (first ?? panel.current)?.focus();
    const onPointer = (event: PointerEvent) => {
      const target = event.target as Node;
      if (panel.current?.contains(target) || trig?.contains(target)) return;
      setOpenedOn(null);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setOpenedOn(null);
      }
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
      trig?.focus({ preventScroll: true });
    };
  }, [shown]);

  // Tab and Shift+Tab wrap inside the panel while it is open.
  function trapTab(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.key !== 'Tab' || !panel.current) return;
    const items = [...panel.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
      (el) => el.offsetParent !== null,
    );
    if (items.length === 0) {
      event.preventDefault();
      return;
    }
    const firstItem = items[0] as HTMLElement;
    const lastItem = items[items.length - 1] as HTMLElement;
    const active = document.activeElement;
    if (event.shiftKey && (active === firstItem || active === panel.current)) {
      event.preventDefault();
      lastItem.focus();
    } else if (!event.shiftKey && active === lastItem) {
      event.preventDefault();
      firstItem.focus();
    }
  }

  const mobile = placement?.mobile ?? false;
  return (
    <>
      <button
        ref={button}
        type="button"
        aria-label={triggerLabel ? triggerLabel(open) : undefined}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-controls={open ? panelId : undefined}
        onClick={() => setOpenedOn(open ? null : pathname)}
        className={
          bare
            ? triggerClassName
            : `inline-flex h-11 items-center gap-1.5 rounded-full px-2.5 text-body font-medium text-text hover:bg-surface-2 sm:gap-2 sm:px-3 ${triggerClassName}`
        }
      >
        {trigger}
        {bare ? null : (
          <>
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
          </>
        )}
      </button>
      {open && placement
        ? createPortal(
            <>
              {mobile ? (
                // A dim backdrop on phones. It is below the panel and above everything else; a tap on it closes the menu.
                // It starts under the header, so the avatar or chip that opened the menu stays clear.
                <div
                  aria-hidden="true"
                  onPointerDown={close}
                  style={{ top: placement.style.top }}
                  className="tw-menu-backdrop fixed inset-x-0 bottom-0 z-[60] bg-black/40 [animation:tw-menu-fade_150ms_ease-out]"
                />
              ) : null}
              {/* A click on a link inside closes the menu; a button closes it by calling `close` (or by changing the page). */}
              {/* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions */}
              <div
                ref={panel}
                id={panelId}
                role="dialog"
                aria-label={label}
                tabIndex={-1}
                onKeyDown={trapTab}
                onClick={(event) => {
                  if ((event.target as Element).closest('a[href]')) close();
                }}
                style={placement.style}
                className={`tw-menu z-[70] overflow-y-auto overscroll-contain rounded-card border border-border bg-surface p-2 shadow-lg outline-none ${
                  mobile ? '[animation:tw-menu-drop_160ms_ease-out]' : ''
                }`}
              >
                {typeof children === 'function' ? children(close) : children}
              </div>
            </>,
            document.body,
          )
        : null}
    </>
  );
}
