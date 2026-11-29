'use client';

import { useState } from 'react';
import { QrCode } from '@/components/commerce/qr-code';
import { CopyButton } from '@/components/ui/copy-button';
import { MoneyInput } from '@/components/ui/money-input';
import { Alert, Button } from '@/components/ui/primitives';
import { api, errorMessage } from '@/lib/api-client';
import { shareText } from './share-text';
import { useShare } from './use-share';

interface LinkCreated {
  url: string;
  amount: { display: string };
}

/**
 * Request QUSDC: type an amount and make an ordinary payment link for it (the same links as the Business app, no new data
 * model). The QR and the share text then point at the link, where the payer sees the amount and pays from their wallet. The
 * request also appears in History under Requests.
 */
export function RequestView({
  handle,
  address,
  tokenSymbol,
}: {
  handle: string | null;
  address: string;
  tokenSymbol: string;
}) {
  const share = useShare();
  const [amountText, setAmountText] = useState('');
  const [amountUnits, setAmountUnits] = useState<bigint | null>(null);
  const [request, setRequest] = useState<LinkCreated | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function createRequest() {
    setBusy(true);
    setError(null);
    try {
      setRequest(
        await api.post<LinkCreated>(
          '/api/v1/links',
          {
            title: handle ? `Payment request from @${handle}` : 'Payment request',
            amount: amountText,
          },
          { idempotent: true },
        ),
      );
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  if (request) {
    const text = shareText({
      handle,
      address,
      tokenSymbol,
      request: { amount: request.amount.display, url: request.url },
    });
    return (
      <div className="space-y-6">
        <div className="flex flex-col items-center gap-3">
          <QrCode value={request.url} label="QR code of your payment request link" size={224} />
          <p className="text-caption text-text-muted">
            Scan to pay {request.amount.display} {tokenSymbol}.
          </p>
        </div>
        <Alert tone="success">
          Request link ready for {request.amount.display} {tokenSymbol}. It also appears in your
          history under Requests.
        </Alert>
        <div className="flex min-w-0 items-center justify-between gap-2 border-y border-border py-2">
          <p className="min-w-0 break-all font-mono text-caption text-text">{request.url}</p>
          <CopyButton value={request.url} label="request link" touch />
        </div>
        <p className="whitespace-pre-line break-words text-body text-text">{text}</p>
        <div className="space-y-3">
          <Button size="lg" onClick={() => void share(text)}>
            Share
          </Button>
          <Button
            variant="secondary"
            onClick={() => {
              setRequest(null);
              setAmountText('');
              setAmountUnits(null);
            }}
          >
            Request a different amount
          </Button>
        </div>
      </div>
    );
  }

  return (
    <form
      className="space-y-6"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void createRequest();
      }}
    >
      <p className="text-body text-text-muted">
        Make a link for a fixed amount and share it. The payer sees the amount and pays from their
        wallet.
      </p>
      {error ? <Alert>{error}</Alert> : null}
      <MoneyInput
        label={`Amount (${tokenSymbol})`}
        required
        value={amountText}
        onChange={(t, u) => {
          setAmountText(t);
          setAmountUnits(u);
        }}
      />
      <Button type="submit" size="lg" busy={busy} disabled={amountUnits === null}>
        Create request link
      </Button>
    </form>
  );
}
