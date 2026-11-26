import type { ReactNode } from 'react';

export type BadgeTone = 'neutral' | 'info' | 'success' | 'success-outline' | 'warning' | 'danger';

const tones: Record<BadgeTone, string> = {
  neutral: 'bg-surface-2 text-text-muted border-border',
  info: 'bg-info-50 text-info-600 border-info-600/20',
  success: 'bg-success-50 text-success-600 border-success-600/20',
  'success-outline': 'bg-surface text-success-600 border-success-600/60',
  warning: 'bg-warning-50 text-warning-600 border-warning-600/20',
  danger: 'bg-danger-50 text-danger-600 border-danger-600/20',
};

/** A pill with text. Badges always carry text, never color alone (DESIGN_SYSTEM §2). */
export function Badge({
  tone = 'neutral',
  pulse = false,
  children,
}: {
  tone?: BadgeTone;
  /** A pulsing dot for work in progress (reduced-motion users get a still dot). */
  pulse?: boolean;
  children: ReactNode;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-caption font-medium whitespace-nowrap ${tones[tone]}`}
    >
      {pulse ? (
        <span
          aria-hidden="true"
          className="size-1.5 rounded-full bg-current [animation:tw-pulse-dot_1.4s_ease-in-out_infinite]"
        />
      ) : null}
      {children}
    </span>
  );
}
