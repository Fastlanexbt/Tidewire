/**
 * The progress indicator of the sign-up path: Account type, Your details, Verify email, Connect wallet. The current
 * step is a filled dot with its label; finished steps carry a tick; later steps are outlined. On a phone only the
 * current label shows (the rest are dots), and a screen reader hears "Step 3 of 4: Verify email".
 */
export const SIGNUP_STEPS = [
  'Account type',
  'Your details',
  'Verify email',
  'Connect wallet',
] as const;

export function StepIndicator({ current }: { current: 1 | 2 | 3 | 4 }) {
  return (
    <nav aria-label="Sign-up progress" className="mb-5 w-full">
      <p className="sr-only">
        Step {current} of {SIGNUP_STEPS.length}: {SIGNUP_STEPS[current - 1]}
      </p>
      <ol className="flex items-start justify-between gap-1" aria-hidden="true">
        {SIGNUP_STEPS.map((label, index) => {
          const step = index + 1;
          const done = step < current;
          const here = step === current;
          return (
            <li key={label} className="flex flex-1 flex-col items-center gap-2 text-center">
              <span className="flex w-full items-center">
                <span
                  className={`h-px flex-1 ${index === 0 ? 'bg-transparent' : done || here ? 'bg-brand-900' : 'bg-border-strong'}`}
                />
                <span
                  className={`flex size-7 shrink-0 items-center justify-center rounded-full border text-caption font-semibold ${
                    done || here
                      ? 'border-brand-900 bg-brand-900 text-text-inverse'
                      : 'border-border-strong bg-surface text-text-muted'
                  }`}
                >
                  {done ? (
                    <svg
                      viewBox="0 0 24 24"
                      className="size-3.5"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="3"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M5 12.5l4.5 4.5L19 7.5" />
                    </svg>
                  ) : (
                    step
                  )}
                </span>
                <span
                  className={`h-px flex-1 ${index === SIGNUP_STEPS.length - 1 ? 'bg-transparent' : done ? 'bg-brand-900' : 'bg-border-strong'}`}
                />
              </span>
              <span
                className={`t-eyebrow text-[10px] leading-3 ${here ? 'text-text' : 'hidden text-text-muted sm:block'}`}
              >
                {label}
              </span>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
