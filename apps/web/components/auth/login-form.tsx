'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { FormEvent } from 'react';
import { Alert, Button, TextField } from '@/components/ui/primitives';
import { authClient } from '@/lib/auth/client';
import { AuthCard, Divider } from './auth-card';
import { WalletLogin } from './wallet-login';

/** Email + password, or "Continue with QIE Wallet" first. Errors are generic: they never say whether an email exists. */
export function LoginForm({ next }: { next?: string }) {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    // callbackURL matters only for an unverified person: Better Auth then emails a fresh verification link
    // that lands on the wallet setup step, exactly like the one sent at signup.
    const { error: failure } = await authClient.signIn.email({
      email,
      password,
      callbackURL: '/continue',
    });
    setBusy(false);
    if (!failure) {
      router.push(next ?? '/continue');
      router.refresh();
      return;
    }
    if (failure.status === 403) {
      // Better Auth sent a fresh verification link: send them to the page that explains it.
      router.push(`/verify-email?email=${encodeURIComponent(email)}`);
      return;
    }
    setError(
      failure.status === 429
        ? 'Too many attempts. Wait a minute and try again.'
        : 'Email or password is incorrect.',
    );
  }

  return (
    <AuthCard
      title="Sign in"
      subtitle="Welcome back."
      footer={
        <>
          New to Tidewire?{' '}
          <Link href="/register" className="font-medium text-brand-600 underline">
            Create an account
          </Link>
        </>
      }
    >
      <WalletLogin next={next} />
      <Divider>or use email</Divider>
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
        <TextField
          label="Password"
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <Button type="submit" busy={busy}>
          {busy ? 'Signing in…' : 'Sign in'}
        </Button>
        <p className="text-center text-body">
          <Link href="/forgot-password" className="text-text-muted underline">
            Forgot your password?
          </Link>
        </p>
      </form>
    </AuthCard>
  );
}
