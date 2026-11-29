'use client';

import { useState } from 'react';
import { Alert, Button, TextField } from '@/components/ui/primitives';
import { api, errorMessage } from '@/lib/api-client';
import type { RecipientView } from '@/lib/api';

/** What POST /api/v1/send/recipient answers. */
export interface ResolvedRecipient {
  target: { kind: 'handle'; handle: string; displayName: string } | { kind: 'address' };
  recipient: RecipientView;
}

/**
 * Step 1 of Send: who gets the money. A @handle or a wallet address, checked on the server (valid, a handle that exists and
 * has a wallet, not one of your own wallets) before the person can go on. The error is the server's sentence, shown as it is.
 */
export function RecipientStep({ onResolved }: { onResolved: (r: ResolvedRecipient) => void }) {
  const [to, setTo] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      onResolved(await api.post<ResolvedRecipient>('/api/v1/send/recipient', { to }));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="space-y-4"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <h2 className="text-h2 font-semibold text-text">Who are you sending to?</h2>
      {error ? <Alert>{error}</Alert> : null}
      <TextField
        label="@handle or wallet address"
        placeholder="@name or 0x…"
        autoComplete="off"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        required
        value={to}
        onChange={(e) => setTo(e.target.value)}
        hint="Their @handle on Tidewire, or the address of any QIE wallet."
      />
      <Button type="submit" busy={busy} disabled={to.trim() === ''}>
        {busy ? 'Checking…' : 'Continue'}
      </Button>
    </form>
  );
}
