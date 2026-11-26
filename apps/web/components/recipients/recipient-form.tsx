'use client';

import { COUNTRY_CODES } from '@tidewire/core/identity';
import { getAddress, isAddress } from 'viem';
import { useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { Alert, Button, SelectField, TextareaField, TextField } from '@/components/ui/primitives';
import { api, ApiError, errorMessage } from '@/lib/api-client';
import type { RecipientView } from '@/lib/api';

/**
 * Add or edit a recipient (POST /recipients, PATCH /recipients/{id}). The wallet address is checked as the person
 * types it away from the field, and shown in its checksummed form: the server checksums it again and is the one
 * that decides. Payments on QIE cannot be undone, so the form says so right where the address goes.
 */
export function RecipientForm({
  initial,
  onSaved,
  onCancel,
}: {
  initial?: RecipientView;
  onSaved: (recipient: RecipientView) => void;
  onCancel: () => void;
}) {
  const countries = useMemo(() => {
    const names = new Intl.DisplayNames(['en'], { type: 'region' });
    return COUNTRY_CODES.map((code) => ({ code, name: names.of(code) ?? code })).sort((a, b) =>
      a.name.localeCompare(b.name),
    );
  }, []);

  const [type, setType] = useState<'INDIVIDUAL' | 'BUSINESS'>(initial?.type ?? 'INDIVIDUAL');
  const [name, setName] = useState(initial?.name ?? '');
  const [wallet, setWallet] = useState(initial?.walletAddress ?? '');
  const [email, setEmail] = useState(initial?.email ?? '');
  const [country, setCountry] = useState(initial?.country ?? '');
  const [notes, setNotes] = useState(initial?.notes ?? '');
  const [walletTouched, setWalletTouched] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const walletValid = isAddress(wallet.trim(), { strict: false });
  const walletError =
    fieldErrors.walletAddress ??
    (walletTouched && wallet.trim() !== '' && !walletValid
      ? 'Enter a valid wallet address (0x followed by 40 letters and numbers)'
      : undefined);
  const checksummed = walletValid ? getAddress(wallet.trim()) : null;

  async function submit(event: FormEvent) {
    event.preventDefault();
    setWalletTouched(true);
    if (!walletValid) return;
    setBusy(true);
    setFormError(null);
    setFieldErrors({});
    const body = {
      type,
      name,
      walletAddress: checksummed,
      email,
      country,
      notes,
    };
    try {
      const saved = initial
        ? await api.patch<RecipientView>(`/api/v1/recipients/${initial.id}`, body)
        : await api.post<RecipientView>('/api/v1/recipients', body, { idempotent: true });
      onSaved(saved);
    } catch (error) {
      if (error instanceof ApiError && error.problem.errors?.length) {
        setFieldErrors(Object.fromEntries(error.problem.errors.map((e) => [e.path, e.message])));
        setFormError('Check the highlighted fields.');
      } else {
        setFormError(errorMessage(error));
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      {formError ? <Alert>{formError}</Alert> : null}
      <TextField
        label="Name"
        autoComplete="off"
        required
        value={name}
        onChange={(e) => setName(e.target.value)}
        error={fieldErrors.name}
      />
      <SelectField
        label="Type"
        value={type}
        onChange={(e) => setType(e.target.value as 'INDIVIDUAL' | 'BUSINESS')}
        error={fieldErrors.type}
      >
        <option value="INDIVIDUAL">Individual</option>
        <option value="BUSINESS">Business</option>
      </SelectField>
      <TextField
        label="Wallet address"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        required
        className="font-mono"
        value={wallet}
        onChange={(e) => setWallet(e.target.value)}
        onBlur={() => setWalletTouched(true)}
        error={walletError}
        hint={
          checksummed
            ? `Saved as ${checksummed}. Payments on QIE cannot be undone, so check it with the recipient.`
            : 'Payments on QIE cannot be undone, so check the address with the recipient.'
        }
      />
      <TextField
        label="Email (optional)"
        type="email"
        autoComplete="off"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        error={fieldErrors.email}
      />
      <SelectField
        label="Country (optional)"
        value={country}
        onChange={(e) => setCountry(e.target.value)}
        error={fieldErrors.country}
      >
        <option value="">Not set</option>
        {countries.map((c) => (
          <option key={c.code} value={c.code}>
            {c.name}
          </option>
        ))}
      </SelectField>
      <TextareaField
        label="Notes (optional)"
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
        error={fieldErrors.notes}
      />
      <div className="flex justify-end gap-3 pt-2">
        <Button type="button" variant="secondary" full={false} onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" full={false} busy={busy}>
          {initial ? 'Save changes' : 'Add recipient'}
        </Button>
      </div>
    </form>
  );
}
