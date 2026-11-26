import type { PaymentStatus } from './status-badge';

/**
 * PaymentTimeline (DESIGN_SYSTEM §3): vertical steps Created → Approved → Submitted → Confirmed on QIE →
 * Completed, with a timestamp where one is known. Only the step in progress pulses. Timestamps are formatted in
 * UTC so the server and the browser render the same text.
 */

export type StepState = 'done' | 'current' | 'upcoming' | 'failed';

export interface TimelineStep {
  key: string;
  label: string;
  state: StepState;
  at?: Date | string | null;
}

const STEPS = [
  { key: 'created', label: 'Created' },
  { key: 'approved', label: 'Approved' },
  { key: 'submitted', label: 'Submitted' },
  { key: 'confirmed', label: 'Confirmed on QIE' },
  { key: 'completed', label: 'Completed' },
] as const;

/** Which step each status has reached (the index of the last completed step; the next one is "current"). */
const REACHED: Partial<Record<PaymentStatus, number>> = {
  DRAFT: 0,
  PENDING_APPROVAL: 0,
  AWAITING_FUNDING: 1,
  SETTLING: 2,
  SETTLED_ON_CHAIN: 3,
  COMPLETED: 4,
};

/** Builds the steps for a status. `times` maps a step key to when it happened, if the events say so. */
export function stepsForStatus(
  status: PaymentStatus,
  times: Partial<Record<(typeof STEPS)[number]['key'], Date | string>> = {},
): TimelineStep[] {
  const failed = ['FAILED', 'CANCELLED', 'EXPIRED', 'UNDER_REVIEW'].includes(status);
  const reached = REACHED[status] ?? 1;
  return STEPS.map((step, index) => {
    let state: StepState = 'upcoming';
    if (index <= reached) state = 'done';
    else if (index === reached + 1) state = failed ? 'failed' : 'current';
    if (status === 'COMPLETED') state = 'done';
    return { ...step, state, at: times[step.key] ?? null };
  });
}

const stamp = new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'UTC',
});

const dot: Record<StepState, string> = {
  done: 'bg-brand-600 border-brand-600',
  current: 'bg-surface border-info-600 [animation:tw-pulse-dot_1.4s_ease-in-out_infinite]',
  upcoming: 'bg-surface border-border-strong',
  failed: 'bg-danger-600 border-danger-600',
};

const stateText: Record<StepState, string> = {
  done: 'Done',
  current: 'In progress',
  upcoming: 'Not yet',
  failed: 'Stopped',
};

export function PaymentTimeline({ steps }: { steps: TimelineStep[] }) {
  return (
    <ol aria-label="Payment progress" className="space-y-0">
      {steps.map((step, index) => (
        <li key={step.key} className="relative flex gap-3 pb-5 last:pb-0">
          {index < steps.length - 1 ? (
            <span
              aria-hidden="true"
              className={`absolute top-4 left-[7px] h-full w-px ${
                step.state === 'done' ? 'bg-brand-600' : 'bg-border-strong'
              }`}
            />
          ) : null}
          <span
            aria-hidden="true"
            className={`relative z-10 mt-1 size-[15px] shrink-0 rounded-full border-2 ${dot[step.state]}`}
          />
          <div>
            <p
              className={`text-body font-medium ${
                step.state === 'upcoming' ? 'text-text-muted' : 'text-text'
              }`}
            >
              {step.label} <span className="sr-only">({stateText[step.state]})</span>
            </p>
            {step.at ? (
              <time
                dateTime={new Date(step.at).toISOString()}
                className="text-caption text-text-muted"
              >
                {stamp.format(new Date(step.at))} UTC
              </time>
            ) : null}
          </div>
        </li>
      ))}
    </ol>
  );
}
