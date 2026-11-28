import type { ReactNode } from 'react';

export type BadgeTone = 'neutral' | 'info' | 'success' | 'success-outline' | 'warning' | 'danger';

/** The token pairs of every chip tone (text on fill). A test computes their contrast from tokens.css. */
export const BADGE_TONES: Record<BadgeTone, string> = {
  neutral: 'bg-surface-2 text-text-muted border-border',
  info: 'bg-info-50 text-info-600 border-info-600/20',
  success: 'bg-success-50 text-success-600 border-success-600/20',
  'success-outline': 'bg-surface text-success-600 border-success-600/60',
  warning: 'bg-warning-50 text-warning-600 border-warning-600/20',
  danger: 'bg-danger-50 text-danger-600 border-danger-600/20',
};

/** The foreground and background tokens behind each tone, for the contrast test. */
export const BADGE_TOKEN_PAIRS: Record<BadgeTone, readonly [string, string]> = {
  neutral: ['text-muted', 'surface-2'],
  info: ['info-600', 'info-50'],
  success: ['success-600', 'success-50'],
  'success-outline': ['success-600', 'surface'],
  warning: ['warning-600', 'warning-50'],
  danger: ['danger-600', 'danger-50'],
};

/** Small status icons (24x24 outline paths). A status is never colour alone: a text label AND an icon. */
export type BadgeIcon = 'dot' | 'clock' | 'check' | 'x' | 'alert' | 'ban' | 'send' | 'undo';
const ICON_PATHS: Record<BadgeIcon, string> = {
  dot: 'M12 12h.01',
  clock: 'M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  x: 'M6 6l12 12M18 6L6 18',
  alert:
    'M12 8v5M12 16.5h.01M10.3 4.2L2.8 17.5A2 2 0 0 0 4.5 20.5h15a2 2 0 0 0 1.7-3L13.7 4.2a2 2 0 0 0-3.4 0z',
  ban: 'M5.6 5.6l12.8 12.8M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z',
  send: 'M4 12l16-8-6 16-3-7z',
  undo: 'M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-2',
};

/** A pill with an optional icon and text. Badges always carry text, never colour alone (DESIGN_SYSTEM §2). */
export function Badge({
  tone = 'neutral',
  pulse = false,
  icon,
  children,
}: {
  tone?: BadgeTone;
  /** A pulsing dot for work in progress (reduced-motion users get a still dot). */
  pulse?: boolean;
  icon?: BadgeIcon;
  children: ReactNode;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-caption font-medium whitespace-nowrap ${BADGE_TONES[tone]}`}
    >
      {pulse ? (
        <span
          aria-hidden="true"
          className="size-1.5 rounded-full bg-current [animation:tw-pulse-dot_1.4s_ease-in-out_infinite]"
        />
      ) : icon ? (
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          className="size-3.5"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d={ICON_PATHS[icon]} />
        </svg>
      ) : null}
      {children}
    </span>
  );
}
