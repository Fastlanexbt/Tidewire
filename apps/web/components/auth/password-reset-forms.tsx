'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { FormEvent } from 'react';
import { Alert, Button, TextField } from '@/components/ui/primitives';
import { authClient } from '@/lib/auth/client';
import { AuthCard } from './auth-card';
import { PasswordRules } from './password-rules';

/** Step 1: ask for the link. The answer is the same whether or not the email has an account. */
export function ForgotPasswordForm() {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const { error: failure } = await authClient.requestPasswordReset({
      email,
      redirectTo: '/reset-password',
    });
    setBusy(false);
    if (failure && failure.status === 429)
      setError('Too many requests. Wait a minute and try again.');
    else setSent(true);
  }

  return (
    <AuthCard
      title="Reset your password"
      subtitle="We will email you a link that works for one hour."
      footer={
        <Link href="/login" className="font-medium text-brand-600 underline">
          Back to sign in
        </Link>
      }
    >
      {sent ? (
        <Alert tone="success">
          If that email has an account, a reset link is on its way. Check your inbox.
        </Alert>
      ) : (
        <form onSubmit={submit} className="space-y-4" noValidate>
          {error ? <Alert>{error}</Alert> : null}
          <TextField
            label="Email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <Button type="submit" busy={busy}>
            {busy ? 'Sending…' : 'Send reset link'}
          </Button>
        </form>
      )}
    </AuthCard>
  );
}

/** Step 2: choose the new password from the emailed link (`?token=`). */
export function ResetPasswordForm({ token, invalid }: { token: string | null; invalid: boolean }) {
  const router = useRouter();
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!token || invalid) {
    return (
      <AuthCard title="This link has expired" subtitle="Reset links work once, for one hour.">
        <Link
          href="/forgot-password"
          className="block text-center text-body font-medium text-brand-600 underline"
        >
          Ask for a new link
        </Link>
      </AuthCard>
    );
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const { error: failure } = await authClient.resetPassword({
      newPassword: password,
      token: token ?? '',
    });
    setBusy(false);
    if (!failure) {
      router.replace('/login/password?reset=1');
      return;
    }
    setError(
      failure.status === 422
        ? (failure.message ?? 'Choose a stronger password.')
        : 'That link is no longer valid. Ask for a new one.',
    );
  }

  return (
    <AuthCard title="Choose a new password">
      <form onSubmit={submit} className="space-y-4" noValidate>
        {error ? <Alert>{error}</Alert> : null}
        <div className="space-y-2">
          <TextField
            label="New password"
            type="password"
            autoComplete="new-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <PasswordRules password={password} />
        </div>
        <Button type="submit" busy={busy}>
          {busy ? 'Saving…' : 'Save new password'}
        </Button>
      </form>
    </AuthCard>
  );
}
