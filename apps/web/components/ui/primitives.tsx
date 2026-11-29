'use client';

import type {
  ButtonHTMLAttributes,
  InputHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
} from 'react';
import { useId } from 'react';
import { buttonClass } from './button-styles';
import type { ButtonSize, ButtonVariant } from './button-styles';

/**
 * Form primitives styled with the design tokens (DESIGN_SYSTEM §3). Every input has a visible label, a hint or
 * error wired with aria-describedby, and errors announce through role="alert".
 */

export const controlClass =
  'block w-full rounded-input border border-border-strong bg-surface px-3.5 h-11 lg:h-10 text-body text-text placeholder:text-text-subtle transition-colors duration-150 hover:border-text-subtle focus-visible:border-brand-500 disabled:bg-surface-2 disabled:text-text-subtle aria-[invalid=true]:border-danger-600';

export function Field({
  label,
  hint,
  error,
  children,
}: {
  label: string;
  hint?: string;
  error?: string | null;
  children: (props: { id: string; describedBy: string | undefined; invalid: boolean }) => ReactNode;
}) {
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const describedBy =
    [hint ? hintId : null, error ? errorId : null].filter(Boolean).join(' ') || undefined;
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-body font-medium text-text">
        {label}
      </label>
      {children({ id, describedBy, invalid: Boolean(error) })}
      {hint && !error ? (
        <p id={hintId} className="text-caption text-text-muted">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} role="alert" className="text-caption text-danger-600">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function TextField({
  label,
  hint,
  error,
  className = '',
  ...input
}: {
  label: string;
  hint?: string;
  error?: string | null;
} & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <Field label={label} hint={hint} error={error}>
      {({ id, describedBy, invalid }) => (
        <input
          id={id}
          aria-describedby={describedBy}
          aria-invalid={invalid}
          {...input}
          className={`${controlClass} ${className}`}
        />
      )}
    </Field>
  );
}

export function TextareaField({
  label,
  hint,
  error,
  ...textarea
}: {
  label: string;
  hint?: string;
  error?: string | null;
} & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <Field label={label} hint={hint} error={error}>
      {({ id, describedBy, invalid }) => (
        <textarea
          id={id}
          aria-describedby={describedBy}
          aria-invalid={invalid}
          className={`${controlClass} h-auto min-h-24 py-2`}
          {...textarea}
        />
      )}
    </Field>
  );
}

export function SelectField({
  label,
  hint,
  error,
  children,
  ...select
}: {
  label: string;
  hint?: string;
  error?: string | null;
  children: ReactNode;
} & SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <Field label={label} hint={hint} error={error}>
      {({ id, describedBy, invalid }) => (
        <select
          id={id}
          aria-describedby={describedBy}
          aria-invalid={invalid}
          className={controlClass}
          {...select}
        >
          {children}
        </select>
      )}
    </Field>
  );
}

export function Spinner({ className = '' }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className={`size-4 animate-spin ${className}`}
      fill="none"
      stroke="currentColor"
      strokeWidth="3"
    >
      <circle cx="12" cy="12" r="9" opacity="0.25" />
      <path d="M21 12a9 9 0 0 0-9-9" strokeLinecap="round" />
    </svg>
  );
}

/**
 * Button. While `busy` it is disabled and shows a spinner in front of its (unchanged) label; with the default
 * full width the button never changes size. Pass `full={false}` for an inline button.
 */
export function Button({
  variant = 'primary',
  size = 'md',
  full = true,
  busy = false,
  className = '',
  children,
  ...props
}: {
  variant?: ButtonVariant;
  size?: ButtonSize;
  full?: boolean;
  busy?: boolean;
} & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      {...props}
      disabled={props.disabled || busy}
      aria-busy={busy || undefined}
      className={buttonClass({ variant, size, full, className })}
    >
      {busy ? <Spinner /> : null}
      {children}
    </button>
  );
}

const alertTones = {
  danger: 'border-danger-600/30 bg-danger-50 text-danger-600',
  warning: 'border-warning-600/30 bg-warning-50 text-warning-600',
  info: 'border-info-600/30 bg-info-50 text-info-600',
  success: 'border-success-600/30 bg-success-50 text-success-600',
};

export function Alert({
  tone = 'danger',
  children,
}: {
  tone?: keyof typeof alertTones;
  children: ReactNode;
}) {
  return (
    <div
      role={tone === 'danger' ? 'alert' : 'status'}
      className={`rounded-card border px-4 py-3 text-body ${alertTones[tone]}`}
    >
      {children}
    </div>
  );
}
