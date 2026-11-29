'use client';

import { suggestHandle } from '@tidewire/core/identity';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Alert, Button, TextField } from '@/components/ui/primitives';
import { api, errorMessage } from '@/lib/api-client';
import { authClient } from '@/lib/auth/client';
import { AuthCard } from './auth-card';

type AccountType = 'INDIVIDUAL' | 'BUSINESS';
type HandleState =
  { state: 'idle' } | { state: 'checking' } | { state: 'ok' } | { state: 'bad'; message: string };

const TYPES: { type: AccountType; title: string; blurb: string }[] = [
  { type: 'INDIVIDUAL', title: 'Individual', blurb: 'Send, receive and hold digital dollars' },
  { type: 'BUSINESS', title: 'Business', blurb: 'Invoice clients and pay your team' },
];

/** One short step for a first-time address: the account type, the name, and an @handle (Individual) or a business name. */
export function SetupForm({ email, name: initialName }: { email: string; name: string }) {
  const router = useRouter();
  // Nothing is preselected: a first-time person chooses. The fields for the choice appear once they have.
  const [type, setType] = useState<AccountType | null>(null);
  const [name, setName] = useState(initialName);
  const [businessName, setBusinessName] = useState('');
  const [handle, setHandle] = useState(() => suggestHandle(email));
  const [handleStatus, setHandleStatus] = useState<HandleState>({ state: 'idle' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Is the handle free? Asked a moment after typing stops. If the suggestion is taken, a few digits are added until one is free.
  useEffect(() => {
    if (type !== 'INDIVIDUAL' || handle.trim() === '') return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      setHandleStatus({ state: 'checking' });
      try {
        const answer = await api.get<{ available: boolean; message?: string }>(
          `/api/v1/handles/${encodeURIComponent(handle.trim())}/available`,
        );
        if (cancelled) return;
        setHandleStatus(
          answer.available
            ? { state: 'ok' }
            : { state: 'bad', message: answer.message ?? 'That handle is taken' },
        );
      } catch {
        if (!cancelled) setHandleStatus({ state: 'idle' }); // the server decides again on submit
      }
    }, 400);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [handle, type]);

  function nextSuggestion() {
    setHandle(suggestHandle(email, String(Math.floor(100 + Math.random() * 900))));
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (type === null) return;
    setBusy(true);
    setError(null);
    try {
      await api.post(
        '/api/v1/signup/complete',
        type === 'INDIVIDUAL'
          ? { accountType: type, name, handle }
          : { accountType: type, name, businessName },
      );
      router.replace('/continue'); // the home of the new account
      router.refresh();
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  }

  const handleError = handleStatus.state === 'bad' ? handleStatus.message : undefined;
  return (
    <AuthCard
      title="How will you use Tidewire?"
      subtitle={`Signed in as ${email}`}
      footer={
        <button
          type="button"
          className="inline-flex min-h-11 items-center font-medium text-brand-600 underline"
          onClick={async () => {
            await authClient.signOut();
            router.replace('/login');
            router.refresh();
          }}
        >
          Use a different email
        </button>
      }
    >
      <form onSubmit={submit} className="space-y-4" noValidate>
        {error ? <Alert>{error}</Alert> : null}
        <div role="radiogroup" aria-label="Account type" className="grid gap-3">
          {TYPES.map((t) => (
            <button
              key={t.type}
              type="button"
              role="radio"
              aria-checked={type === t.type}
              onClick={() => setType(t.type)}
              className={`min-h-11 rounded-card border p-4 text-left ${
                type === t.type
                  ? 'border-brand-600 bg-brand-50'
                  : 'border-border-strong bg-surface hover:border-brand-500 hover:bg-brand-50'
              }`}
            >
              <span className="block text-h3 font-semibold text-text">{t.title}</span>
              <span className="block text-body text-text-muted">{t.blurb}</span>
            </button>
          ))}
        </div>

        {type === null ? (
          <p className="text-body text-text-muted">
            Choose one to continue. You can add a Business account later from your account menu.
          </p>
        ) : (
          <TextField
            label="Your name"
            autoComplete="name"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        )}
        {type === 'BUSINESS' ? (
          <TextField
            label="Business name"
            autoComplete="organization"
            required
            value={businessName}
            onChange={(e) => setBusinessName(e.target.value)}
          />
        ) : type === 'INDIVIDUAL' ? (
          <div aria-live="polite" className="space-y-1">
            <TextField
              label="Your @handle"
              hint={
                handleStatus.state === 'ok'
                  ? 'Available'
                  : handleStatus.state === 'checking'
                    ? 'Checking…'
                    : '3 to 20 letters, numbers or underscores. People use it to pay you.'
              }
              error={handleError}
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              required
              value={handle}
              onChange={(e) => setHandle(e.target.value)}
            />
            {handleStatus.state === 'bad' ? (
              <button
                type="button"
                onClick={nextSuggestion}
                className="inline-flex min-h-11 items-center text-body font-medium text-brand-600 underline underline-offset-4"
              >
                Suggest another
              </button>
            ) : null}
          </div>
        ) : null}

        <Button
          type="submit"
          size="lg"
          busy={busy}
          disabled={
            type === null ||
            name.trim().length < 2 ||
            (type === 'BUSINESS'
              ? businessName.trim().length < 2
              : handle.trim() === '' || handleStatus.state === 'bad')
          }
        >
          {busy ? 'Creating your account…' : 'Continue'}
        </Button>
      </form>
    </AuthCard>
  );
}
