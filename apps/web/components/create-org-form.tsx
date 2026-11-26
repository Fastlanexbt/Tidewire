'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { FormEvent } from 'react';
import { Alert, Button, TextField } from '@/components/ui/primitives';
import { api, errorMessage } from '@/lib/api-client';

/** POST /api/v1/orgs: another organization for the signed-in user (a fresh Idempotency-Key per attempt). */
export function CreateOrgForm() {
  const router = useRouter();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const org = await api.post<{ id: string; name: string }>(
        '/api/v1/orgs',
        { name },
        { idempotent: true },
      );
      setCreated(org.name);
      setName('');
      router.refresh();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-3" noValidate>
      {error ? <Alert>{error}</Alert> : null}
      <div aria-live="polite">
        {created ? <Alert tone="success">Created {created}.</Alert> : null}
      </div>
      <TextField
        label="Organization name"
        required
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <Button type="submit" busy={busy} full={false}>
        {busy ? 'Creating…' : 'Create organization'}
      </Button>
    </form>
  );
}
