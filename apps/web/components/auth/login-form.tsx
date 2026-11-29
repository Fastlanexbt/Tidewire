'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { FormEvent } from 'react';
import { Alert, Button, TextField } from '@/components/ui/primitives';
import { authClient } from '@/lib/auth/client';
import { continueUrl } from '@/lib/home-path';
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
    // callbackURL is where Better Auth itself sends the browser after sign-in, and what the fresh verification link of an
    // unverified person lands on (the wallet setup step, exactly like the one sent at signup). It must carry the same safe
    // ?next= as the router push below, or whichever navigation wins would drop it.
    const destination = continueUrl(next);
    const { error: failure } = await authClient.signIn.email({
      email,
      password,
      callbackURL: destination,
    });
    setBusy(false);
    if (!failure) {
      router.replace(destination); // /continue picks the home (or the wallet step) on the server
      router.refresh();
      return;
    }
    if (failure.status === 403) {
      // Better Auth sent a fresh verification link: send them to the page that explains it.
      router.replace(`/verify-email?email=${encodeURIComponent(email)}`);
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
      title="Sign in with a password"
      subtitle="For accounts that have one."
      footer={
        <>
          No password?{' '}
          <Link
            href={next ? `/login?next=${encodeURIComponent(next)}` : '/login'}
            className="inline-flex min-h-11 items-center font-medium text-brand-600 underline"
          >
            Use an email code instead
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
