'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Alert, Button, TextField } from '@/components/ui/primitives';
import { api, errorMessage } from '@/lib/api-client';
import { authClient } from '@/lib/auth/client';
import {
  codeErrorMessage,
  CODE_LENGTH,
  digitsOnly,
  isCompleteCode,
  looksLikeEmail,
  needsNewCode,
  normalizeEmail,
  RESEND_SECONDS,
} from '@/lib/auth/email-code';
import { continueUrl } from '@/lib/home-path';
import { AuthCard, Divider } from './auth-card';
import { WalletLogin } from './wallet-login';

/** Puts the cursor back in the code box (after a wrong code or a resend). */
const focusCode = () =>
  document.querySelector<HTMLInputElement>('input[autocomplete="one-time-code"]')?.focus();

/**
 * The one sign-in screen, for /login and /register: a new person and a returning person see the same thing. One email field,
 * then a six-digit code that was emailed (it accepts a paste and sends itself on the sixth digit), then /continue decides where
 * they go: home for an existing account, the one short setup step for a first-time address. The screen says "We sent a code"
 * whether or not an account exists. Password sign-in stays as a small link on /login so existing accounts keep working, and
 * "Continue with QIE Wallet" is the secondary option there.
 */
export function EmailCodeFlow({ mode, next }: { mode: 'login' | 'register'; next?: string }) {
  const router = useRouter();
  const [stage, setStage] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [resendIn, setResendIn] = useState(0);

  // The "Resend code" countdown: one tick a second while it is above zero.
  useEffect(() => {
    if (resendIn <= 0) return;
    const timer = setInterval(() => setResendIn((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(timer);
  }, [resendIn > 0]); // eslint-disable-line react-hooks/exhaustive-deps -- restarts only when it starts or stops counting

  async function sendCode(address: string): Promise<boolean> {
    setBusy(true);
    setError(null);
    try {
      await api.post('/api/v1/auth/code', { email: address });
      setResendIn(RESEND_SECONDS);
      return true;
    } catch (e) {
      setError(errorMessage(e)); // a refusal for too many codes, in the server's words
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function submitEmail(event: FormEvent) {
    event.preventDefault();
    const address = normalizeEmail(email);
    setEmail(address);
    if (await sendCode(address)) {
      setCode('');
      setStage('code');
      setTimeout(focusCode, 50); // the cursor goes straight into the code box
    }
  }

  async function verify(value: string) {
    if (busy || !isCompleteCode(value)) return;
    setBusy(true);
    setError(null);
    const { error: failure } = await authClient.signIn.emailOtp({ email, otp: value });
    if (!failure) {
      router.replace(continueUrl(next)); // /continue picks the home, or the setup step for a first-time address
      router.refresh();
      return; // stay busy while the page changes
    }
    setBusy(false);
    setError(codeErrorMessage(failure));
    setCode('');
    if (!needsNewCode(failure)) setTimeout(focusCode, 0);
  }

  async function resend() {
    if (resendIn > 0 || busy) return;
    if (await sendCode(email)) {
      setCode('');
      setError(null);
      focusCode();
    }
  }

  const title = mode === 'login' ? 'Sign in' : 'Create your account';
  if (stage === 'email') {
    return (
      <AuthCard
        title={title}
        subtitle="Enter your email and we will send you a code. No password needed."
      >
        <form onSubmit={submitEmail} className="space-y-4" noValidate>
          {error ? <Alert>{error}</Alert> : null}
          <TextField
            label="Email"
            type="email"
            inputMode="email"
            autoComplete="email"
            autoCapitalize="none"
            spellCheck={false}
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <Button type="submit" size="lg" busy={busy} disabled={!looksLikeEmail(email)}>
            {busy ? 'Sending…' : 'Continue'}
          </Button>
        </form>
        {mode === 'login' ? (
          <>
            <Divider>or</Divider>
            <WalletLogin next={next} />
            <p className="text-center text-body">
              <Link
                href={next ? `/login/password?next=${encodeURIComponent(next)}` : '/login/password'}
                className="inline-flex min-h-11 items-center text-text-muted underline"
              >
                Use password instead
              </Link>
            </p>
          </>
        ) : null}
      </AuthCard>
    );
  }

  return (
    <AuthCard title="Check your email" subtitle={`We sent a code to ${email}`}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void verify(code);
        }}
        className="space-y-4"
        noValidate
      >
        {error ? <Alert>{error}</Alert> : null}
        <TextField
          label="6-digit code"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9]*"
          maxLength={CODE_LENGTH + 4}
          spellCheck={false}
          required
          className="text-center font-mono text-h2 tracking-[0.5em]"
          value={code}
          disabled={busy}
          onChange={(e) => {
            const digits = digitsOnly(e.target.value);
            setCode(digits);
            if (isCompleteCode(digits)) void verify(digits); // the sixth digit sends it
          }}
          hint="Paste it or type it. It works for 10 minutes."
        />
        <Button type="submit" size="lg" busy={busy} disabled={!isCompleteCode(code)}>
          {busy ? 'Checking…' : 'Continue'}
        </Button>
      </form>
      <p className="text-caption text-text-muted" role="status" aria-live="polite">
        Can&rsquo;t find it? Check your spam folder.
      </p>
      <div className="flex flex-col gap-1 text-body">
        <button
          type="button"
          onClick={() => void resend()}
          disabled={resendIn > 0 || busy}
          className="inline-flex min-h-11 items-center justify-center rounded-full font-medium text-brand-600 underline underline-offset-4 disabled:text-text-subtle disabled:no-underline"
        >
          {resendIn > 0 ? `Resend code in ${resendIn}s` : 'Resend code'}
        </button>
        <button
          type="button"
          onClick={() => {
            setStage('email');
            setCode('');
            setError(null);
            setResendIn(0);
          }}
          className="inline-flex min-h-11 items-center justify-center rounded-full text-text-muted underline underline-offset-4"
        >
          Use a different email
        </button>
      </div>
    </AuthCard>
  );
}
