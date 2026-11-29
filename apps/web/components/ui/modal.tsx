'use client';

import { useEffect, useId, useRef } from 'react';
import type { MouseEvent, ReactNode } from 'react';

/**
 * Dialog (centered) and Drawer (the right-hand detail sheet; full screen width on phones) on the native
 * <dialog> element: the browser traps focus inside, makes the rest of the page inert and closes on Escape, and
 * returns focus to the element that opened it. We only add the title wiring, a close button and click-outside.
 */

interface BaseProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: ReactNode;
  /** Buttons for the bottom edge (Dialog only), usually Cancel and a primary action. */
  footer?: ReactNode;
}

function useNativeDialog(open: boolean, onClose: () => void) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  // Escape (and dialog.close()) fire "close"; mirror it into the caller's state.
  const handleClose = () => {
    if (open) onClose();
  };
  // A click on the backdrop lands on the <dialog> element itself, not on its content.
  const handleBackdrop = (event: MouseEvent<HTMLDialogElement>) => {
    if (event.target === event.currentTarget) onClose();
  };
  return { ref, handleClose, handleBackdrop };
}

function CloseButton({ onClose }: { onClose: () => void }) {
  return (
    <button
      type="button"
      onClick={onClose}
      aria-label="Close"
      className="flex size-11 shrink-0 items-center justify-center rounded-input text-text-muted hover:bg-surface-2 hover:text-text lg:size-8"
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        className="size-4"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
      >
        <path d="M6 6l12 12M18 6L6 18" strokeLinecap="round" />
      </svg>
    </button>
  );
}

export function Dialog({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  fullScreenOnPhone = false,
}: BaseProps & {
  /** Below 768px the dialog fills the screen (a full-screen sheet) and scrolls inside; from md up it is the centered dialog. */
  fullScreenOnPhone?: boolean;
}) {
  const { ref, handleClose, handleBackdrop } = useNativeDialog(open, onClose);
  const titleId = useId();
  const descriptionId = useId();
  return (
    // The <dialog> element's backdrop click is a pointer convenience; keyboard users close with Escape or the button.
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      onClose={handleClose}
      onClick={handleBackdrop}
      className={`m-auto w-[calc(100%-2rem)] max-w-lg rounded-xl border border-border bg-surface p-0 text-text shadow-lg ${
        fullScreenOnPhone
          ? 'max-md:m-0 max-md:h-dvh max-md:max-h-none max-md:w-full max-md:max-w-none max-md:rounded-none max-md:border-0'
          : ''
      }`}
    >
      <div className={fullScreenOnPhone ? 'flex h-full flex-col md:block' : undefined}>
        <div className="flex items-start justify-between gap-4 border-b border-border px-4 py-4 md:px-6">
          <div className="min-w-0">
            <h2 id={titleId} className="text-h2 font-semibold">
              {title}
            </h2>
            {description ? (
              <p id={descriptionId} className="mt-0.5 text-body text-text-muted">
                {description}
              </p>
            ) : null}
          </div>
          <CloseButton onClose={onClose} />
        </div>
        <div
          className={`px-4 py-5 md:px-6 ${fullScreenOnPhone ? 'max-md:flex-1 max-md:overflow-y-auto' : ''}`}
        >
          {children}
        </div>
      </div>
      {footer ? (
        <div className="flex justify-end gap-3 border-t border-border bg-surface-2 px-6 py-3">
          {footer}
        </div>
      ) : null}
    </dialog>
  );
}

export function Drawer({
  open,
  onClose,
  title,
  description,
  children,
  side = 'right',
}: BaseProps & { side?: 'left' | 'right' | 'bottom' }) {
  const { ref, handleClose, handleBackdrop } = useNativeDialog(open, onClose);
  const titleId = useId();
  const descriptionId = useId();
  const position =
    side === 'right'
      ? 'inset-y-0 right-0 left-auto h-dvh max-h-none w-full max-w-md border-l sm:w-[28rem] [animation:tw-drawer-in_200ms_ease-out]'
      : side === 'left'
        ? 'inset-y-0 left-0 right-auto h-dvh max-h-none w-full max-w-md border-r sm:w-[28rem] [animation:tw-drawer-in-left_200ms_ease-out]'
        : // a bottom sheet: full width, rounded top corners, as tall as its content (at most 85% of the screen)
          'inset-x-0 bottom-0 top-auto h-auto max-h-[85dvh] w-full max-w-none rounded-t-card-lg border-t [animation:tw-sheet-in_200ms_ease-out]';
  return (
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      onClose={handleClose}
      onClick={handleBackdrop}
      className={`fixed m-0 border-border bg-surface p-0 text-text shadow-lg ${position}`}
    >
      <div className="flex h-full flex-col">
        <div className="flex items-start justify-between gap-4 border-b border-border px-6 py-4">
          <div>
            <h2 id={titleId} className="text-h2 font-semibold">
              {title}
            </h2>
            {description ? (
              <p id={descriptionId} className="mt-0.5 text-body text-text-muted">
                {description}
              </p>
            ) : null}
          </div>
          <CloseButton onClose={onClose} />
        </div>
        <div className="flex-1 overflow-y-auto px-6 py-5">{children}</div>
      </div>
    </dialog>
  );
}
