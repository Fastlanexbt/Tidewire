'use client';

import { MIN_PASSWORD_LENGTH, passwordProblem } from '@tidewire/core/identity';

/**
 * Live password rules under the field (inline, not a surprise after submit). Mirrors the server policy
 * (`passwordProblem`, which stays authoritative); each rule is text, not colour alone, and the list is polite.
 */
export function PasswordRules({
  password,
  email,
  name,
}: {
  password: string;
  email?: string;
  name?: string;
}) {
  if (password.length === 0) {
    return (
      <p className="text-caption text-text-muted">
        Use at least {MIN_PASSWORD_LENGTH} characters. A few random words work well.
      </p>
    );
  }
  const problem = passwordProblem(password, { email, name });
  const rules: { ok: boolean; text: string }[] = [
    {
      ok: password.length >= MIN_PASSWORD_LENGTH,
      text: `At least ${MIN_PASSWORD_LENGTH} characters`,
    },
    { ok: problem !== 'too_common', text: 'Not a common password' },
    { ok: problem !== 'contains_personal_info', text: 'Does not contain your name or email' },
  ];
  return (
    <ul className="space-y-1 text-caption" aria-live="polite">
      {rules.map((r) => (
        <li key={r.text} className={r.ok ? 'text-success-600' : 'text-text-muted'}>
          <span aria-hidden="true">{r.ok ? '✓ ' : '• '}</span>
          <span className="sr-only">{r.ok ? 'Met: ' : 'Not met: '}</span>
          {r.text}
        </li>
      ))}
    </ul>
  );
}
