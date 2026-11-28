'use client';

import { useState } from 'react';
import { CheckoutPreview } from '@/components/checkout/checkout-preview';
import { QrCode } from '@/components/commerce/qr-code';
import { CopyButton } from '@/components/ui/copy-button';
import { Dialog } from '@/components/ui/modal';
import { MoneyInput } from '@/components/ui/money-input';
import { Alert, Button, TextareaField, TextField } from '@/components/ui/primitives';
import { api, ApiError, errorMessage } from '@/lib/api-client';
import type { LinkView } from '@/lib/api';

/** Create a payment link (single-use or reusable, optional expiry) with the payer's page previewed as you type. */
export function LinkCreateDialog({
  open,
  onClose,
  onCreated,
  organizationName,
  feeBps,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (link: LinkView) => void;
  organizationName: string;
  feeBps: number | null;
}) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [units, setUnits] = useState<bigint | null>(null);
  const [singleUse, setSingleUse] = useState(true);
  const [expires, setExpires] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [created, setCreated] = useState<LinkView | null>(null);

  function close() {
    onClose();
    // Start clean the next time (after the closing animation has no content to flash).
    setTimeout(() => {
      setTitle('');
      setDescription('');
      setAmount('');
      setUnits(null);
      setSingleUse(true);
      setExpires('');
      setError(null);
      setFields({});
      setCreated(null);
    }, 200);
  }

  async function create() {
    setBusy(true);
    setError(null);
    setFields({});
    try {
      const link = await api.post<LinkView>(
        '/api/v1/links',
        {
          title,
          description,
          amount,
          singleUse,
          ...(expires ? { expiresAt: new Date(expires).toISOString() } : {}),
        },
        { idempotent: true },
      );
      setCreated(link);
      onCreated(link);
    } catch (e) {
      if (e instanceof ApiError && e.problem.errors?.length) {
        setFields(Object.fromEntries(e.problem.errors.map((f) => [f.path, f.message])));
      } else {
        setError(errorMessage(e));
      }
    } finally {
      setBusy(false);
    }
  }

  if (created) {
    return (
      <Dialog
        open={open}
        onClose={close}
        title="Your link is ready"
        description="Share it anywhere. Whoever opens it can pay from their own wallet."
        footer={
          <Button full={false} onClick={close}>
            Done
          </Button>
        }
      >
        <div className="space-y-4">
          <p className="flex items-center gap-1 break-all rounded-input border border-border bg-surface-2 p-3 text-body">
            <span>{created.url}</span>
            <CopyButton value={created.url} label="payment link" />
          </p>
          <div className="flex justify-center">
            <QrCode value={created.url} label={`QR code for ${created.title}`} />
          </div>
        </div>
      </Dialog>
    );
  }

  return (
    <Dialog
      open={open}
      onClose={close}
      title="New payment link"
      description="A page where anyone can pay you a fixed amount."
      footer={
        <>
          <Button full={false} variant="secondary" onClick={close}>
            Cancel
          </Button>
          <Button full={false} busy={busy} onClick={() => void create()}>
            Create link
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <TextField
          label="Title"
          value={title}
          maxLength={120}
          autoComplete="off"
          error={fields.title}
          onChange={(e) => setTitle(e.target.value)}
        />
        <TextareaField
          label="Description (optional)"
          value={description}
          maxLength={500}
          error={fields.description}
          onChange={(e) => setDescription(e.target.value)}
        />
        <MoneyInput
          label="Amount"
          value={amount}
          error={fields.amount}
          onChange={(text, parsed) => {
            setAmount(text);
            setUnits(parsed);
          }}
        />
        <fieldset className="space-y-2">
          <legend className="text-body font-medium text-text">Who can use it</legend>
          <label className="flex items-start gap-2 text-body">
            <input
              type="radio"
              name="use"
              className="mt-1"
              checked={singleUse}
              onChange={() => setSingleUse(true)}
            />
            <span>
              One payment
              <span className="block text-caption text-text-muted">
                The link closes once it has been paid. Best for one customer.
              </span>
            </span>
          </label>
          <label className="flex items-start gap-2 text-body">
            <input
              type="radio"
              name="use"
              className="mt-1"
              checked={!singleUse}
              onChange={() => setSingleUse(false)}
            />
            <span>
              Many payments
              <span className="block text-caption text-text-muted">
                Anyone can pay again and again, until you disable it.
              </span>
            </span>
          </label>
        </fieldset>
        <TextField
          label="Expires (optional)"
          type="datetime-local"
          value={expires}
          hint="After this time the link refuses payments."
          error={fields.expiresAt}
          onChange={(e) => setExpires(e.target.value)}
        />
        {error ? <Alert>{error}</Alert> : null}
        <CheckoutPreview
          organizationName={organizationName}
          title={title}
          description={description}
          amountUnits={units}
          feeBps={feeBps}
        />
      </div>
    </Dialog>
  );
}
