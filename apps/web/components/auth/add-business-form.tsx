'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { FormEvent } from 'react';
import { Alert, Button, TextField } from '@/components/ui/primitives';
import { api, errorMessage } from '@/lib/api-client';
import { AuthCard } from './auth-card';

/**
 * "Add a Business account" for someone who already has an account (the account menu links here): a workspace name, then the new
 * Business becomes the active account and they land on its overview. Both accounts stay; the account menu switches between them.
 */
export function AddBusinessForm({ email }: { email: string }) {
  const router = useRouter();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const org = await api.post<{ id: string }>('/api/v1/orgs', { name }, { idempotent: true });
      await api.post('/api/v1/me/active-org', { orgId: org.id });
      router.replace('/continue'); // the Business overview
      router.refresh();
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  }

  return (
    <AuthCard
      title="Add a Business account"
      subtitle={`Signed in as ${email}. Your current account stays; you can switch from the account menu.`}
    >
      <form onSubmit={submit} className="space-y-4" noValidate>
        {error ? <Alert>{error}</Alert> : null}
        <TextField
          label="Business name"
          autoComplete="organization"
          required
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <Button type="submit" size="lg" busy={busy} disabled={name.trim().length < 2}>
          {busy ? 'Creating…' : 'Create Business account'}
        </Button>
        <button
          type="button"
          onClick={() => router.back()}
          className="inline-flex min-h-11 w-full items-center justify-center font-medium text-brand-600 underline"
        >
          Cancel
        </button>
      </form>
    </AuthCard>
  );
}
