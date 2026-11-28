'use client';

import { COUNTRY_CODES, validateHandle } from '@tidewire/core/identity';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { Alert, Button, SelectField, TextField } from '@/components/ui/primitives';
import { api, ApiError } from '@/lib/api-client';
import { AuthCard, Divider } from './auth-card';
import { PasswordRules } from './password-rules';
import { WalletLogin } from './wallet-login';

type AccountType = 'INDIVIDUAL' | 'BUSINESS';
type HandleStatus =
  { state: 'idle' } | { state: 'checking' } | { state: 'ok' } | { state: 'bad'; message: string };

const TYPES: { type: AccountType; title: string; blurb: string }[] = [
  { type: 'INDIVIDUAL', title: 'Individual', blurb: 'Send, receive and hold digital dollars' },
  { type: 'BUSINESS', title: 'Business', blurb: 'Invoice clients and pay your team' },
];

/** Country names come from the browser's own data; the codes are the ISO list the server validates against. */
function useCountries() {
  return useMemo(() => {
    const names = new Intl.DisplayNames(['en'], { type: 'region' });
    return COUNTRY_CODES.map((code) => ({ code, name: names.of(code) ?? code })).sort((a, b) =>
      a.name.localeCompare(b.name),
    );
  }, []);
}

export function RegisterFlow() {
  const router = useRouter();
  const countries = useCountries();
  const [type, setType] = useState<AccountType | null>(null);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [country, setCountry] = useState('');
  const [handle, setHandle] = useState('');
  const [businessName, setBusinessName] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // @handle check. The instant part (format, reserved words) is DERIVED while rendering, so no effect has to set
  // state for it; only the server's availability answer, which arrives later, is stored.
  const localHandle = useMemo(
    () => (type === 'INDIVIDUAL' && handle.trim() !== '' ? validateHandle(handle) : null),
    [type, handle],
  );
  const [remote, setRemote] = useState<{
    handle: string;
    available: boolean;
    message?: string;
  } | null>(null);
  const toCheck = localHandle?.ok ? localHandle.handle : null;
  useEffect(() => {
    if (!toCheck) return;
    // Debounced GET /api/v1/handles/{handle}/available (the server re-checks on submit anyway).
    const timer = setTimeout(() => {
      api
        .get<{ available: boolean; message?: string }>(
          `/api/v1/handles/${encodeURIComponent(toCheck)}/available`,
        )
        .then((r) => setRemote({ handle: toCheck, available: r.available, message: r.message }))
        .catch(() => setRemote(null));
    }, 400);
    return () => clearTimeout(timer);
  }, [toCheck]);
  const handleStatus: HandleStatus = !localHandle
    ? { state: 'idle' }
    : !localHandle.ok
      ? { state: 'bad', message: localHandle.message }
      : remote?.handle === localHandle.handle
        ? remote.available
          ? { state: 'ok' }
          : { state: 'bad', message: remote.message ?? 'That handle is not available' }
        : { state: 'checking' };

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!type) return;
    setBusy(true);
    setFormError(null);
    setFieldErrors({});
    try {
      await api.post('/api/v1/signup', {
        name,
        email,
        password,
        country,
        accountType: type,
        ...(type === 'INDIVIDUAL' ? { handle } : { businessName }),
      });
      router.push(`/verify-email?email=${encodeURIComponent(email)}`);
    } catch (error) {
      if (error instanceof ApiError && error.problem.errors?.length) {
        setFieldErrors(Object.fromEntries(error.problem.errors.map((e) => [e.path, e.message])));
        setFormError('Check the highlighted fields.');
      } else {
        setFormError(
          error instanceof ApiError ? error.problem.detail : 'Something went wrong. Try again.',
        );
      }
    } finally {
      setBusy(false);
    }
  }

  const footer = (
    <>
      Already have an account?{' '}
      <Link href="/login" className="font-medium text-brand-600 underline">
        Sign in
      </Link>
    </>
  );

  if (!type) {
    return (
      <AuthCard
        step={1}
        title="How will you use Tidewire?"
        subtitle="Choose an account type. You can change how you use it later."
        footer={footer}
      >
        <div role="radiogroup" aria-label="Account type" className="grid gap-3">
          {TYPES.map((t) => (
            <button
              key={t.type}
              type="button"
              role="radio"
              aria-checked={false}
              onClick={() => setType(t.type)}
              className="rounded-card border border-border-strong bg-surface p-4 text-left hover:border-brand-500 hover:bg-brand-50"
            >
              <span className="block text-h3 font-semibold text-text">{t.title}</span>
              <span className="block text-body text-text-muted">{t.blurb}</span>
            </button>
          ))}
        </div>
        <p className="text-caption text-text-muted">
          Accounts for companies in several countries are planned for a later release.
        </p>
        <Divider>or</Divider>
        <WalletLogin />
        <p className="text-center text-caption text-text-muted">
          Already linked a wallet to an account? Use it above. New here? Pick a type first: a wallet
          is added after you verify your email.
        </p>
      </AuthCard>
    );
  }

  const handleError = handleStatus.state === 'bad' ? handleStatus.message : fieldErrors.handle;
  return (
    <AuthCard
      step={2}
      title={type === 'INDIVIDUAL' ? 'Create your account' : 'Create your business account'}
      subtitle={type === 'INDIVIDUAL' ? 'Individual account' : 'Business account'}
      footer={footer}
    >
      <form onSubmit={submit} className="space-y-4" noValidate>
        {formError ? <Alert>{formError}</Alert> : null}
        <TextField
          label="Your name"
          autoComplete="name"
          required
          value={name}
          onChange={(e) => setName(e.target.value)}
          error={fieldErrors.name}
        />
        {type === 'BUSINESS' ? (
          <TextField
            label="Business name"
            autoComplete="organization"
            required
            value={businessName}
            onChange={(e) => setBusinessName(e.target.value)}
            error={fieldErrors.businessName}
          />
        ) : null}
        <TextField
          label="Email"
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          error={fieldErrors.email}
        />
        <div className="space-y-2">
          <TextField
            label="Password"
            type="password"
            autoComplete="new-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            error={fieldErrors.password}
          />
          <PasswordRules password={password} email={email} name={name} />
        </div>
        <SelectField
          label={type === 'BUSINESS' ? 'Business country' : 'Country'}
          required
          value={country}
          onChange={(e) => setCountry(e.target.value)}
          error={fieldErrors.country}
        >
          <option value="">Choose a country</option>
          {countries.map((c) => (
            <option key={c.code} value={c.code}>
              {c.name}
            </option>
          ))}
        </SelectField>
        {type === 'INDIVIDUAL' ? (
          <div aria-live="polite">
            <TextField
              label="Your @handle"
              hint={
                handleStatus.state === 'ok'
                  ? 'Available'
                  : handleStatus.state === 'checking'
                    ? 'Checking…'
                    : '3 to 20 letters, numbers or underscores. People use it to pay you.'
              }
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              required
              value={handle}
              onChange={(e) => setHandle(e.target.value)}
              error={handleError}
            />
          </div>
        ) : null}
        <Button type="submit" busy={busy}>
          {busy ? 'Creating your account…' : 'Create account'}
        </Button>
        <button
          type="button"
          onClick={() => setType(null)}
          className="w-full text-center text-body text-text-muted underline"
        >
          Choose a different account type
        </button>
      </form>
    </AuthCard>
  );
}
