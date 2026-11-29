'use client';

import { useState } from 'react';
import { QrCode } from '@/components/commerce/qr-code';
import { Card } from '@/components/ui/card';
import { CopyButton } from '@/components/ui/copy-button';
import { MoneyInput } from '@/components/ui/money-input';
import { Alert, Button } from '@/components/ui/primitives';
import { useToast } from '@/components/ui/toast';
import { api, errorMessage } from '@/lib/api-client';
import { shareText } from './share-text';

interface LinkCreated {
  url: string;
  amount: { display: string };
}

/**
 * /receive: your @handle and wallet address with a large QR code of the address. "Request an amount" makes an ordinary payment
 * link for that amount (the same links as the Business app, no new data model): the QR and the share text then point at the
 * link, where the payer sees the amount and pays from their wallet. Share uses the phone's share sheet, else copies the text.
 */
export function ReceiveCard({
  handle,
  address,
  tokenSymbol,
}: {
  handle: string | null;
  address: string;
  tokenSymbol: string;
}) {
  const toast = useToast();
  const [amountText, setAmountText] = useState('');
  const [amountUnits, setAmountUnits] = useState<bigint | null>(null);
  const [request, setRequest] = useState<LinkCreated | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const text = shareText({
    handle,
    address,
    tokenSymbol,
    request: request ? { amount: request.amount.display, url: request.url } : null,
  });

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

  async function share() {
    try {
      if (typeof navigator.share === 'function') {
        await navigator.share({ title: 'Tidewire', text });
        return;
      }
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return; // the person closed the share sheet
    }
    try {
      await navigator.clipboard.writeText(text);
      toast('Copied. Paste it into a message.');
    } catch {
      toast('Could not copy. Select the text and copy it by hand.', 'danger');
    }
  }

  return (
    <div className="mx-auto max-w-md space-y-6">
      <Card>
        <div className="flex flex-col items-center gap-4 text-center">
          {handle ? (
            <div className="flex items-center gap-1">
              <p className="text-h2 font-semibold text-text">@{handle}</p>
              <CopyButton value={`@${handle}`} label="@handle" touch />
            </div>
          ) : null}

          <QrCode
            value={request ? request.url : address}
            label={
              request ? 'QR code of your payment request link' : 'QR code of your wallet address'
            }
            size={224}
          />
          <p className="text-caption text-text-muted">
            {request
              ? `Scan to pay ${request.amount.display} ${tokenSymbol}.`
              : 'Scan to get the wallet address.'}
          </p>

          <div className="flex w-full min-w-0 items-center justify-center gap-1">
            <p className="min-w-0 break-all font-mono text-caption text-text" title={address}>
              {address}
            </p>
            <CopyButton value={address} label="wallet address" touch />
          </div>

          <p className="rounded-card border border-border bg-surface-2 px-4 py-3 text-caption text-text-muted">
            Only send {tokenSymbol} and QIE on QIE Mainnet to this address.
          </p>
        </div>
      </Card>

      <Card>
        <h2 className="text-h2 font-semibold text-text">Request an amount</h2>
        <p className="mt-1 text-body text-text-muted">
          Optional. Make a link for a fixed amount and share it; the payer sees the amount and pays
          from their wallet.
        </p>
        <div className="mt-4 space-y-4">
          {error ? <Alert>{error}</Alert> : null}
          {request ? (
            <div className="space-y-3">
              <Alert tone="success">
                Request link ready for {request.amount.display} {tokenSymbol}. It also appears in
                your history under Requests.
              </Alert>
              <div className="flex min-w-0 items-center gap-1">
                <p className="min-w-0 break-all font-mono text-caption text-text">{request.url}</p>
                <CopyButton value={request.url} label="request link" touch />
              </div>
              <Button
                full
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
          ) : (
            <>
              <MoneyInput
                label={`Amount (${tokenSymbol})`}
                value={amountText}
                onChange={(t, u) => {
                  setAmountText(t);
                  setAmountUnits(u);
                }}
              />
              <Button
                full
                busy={busy}
                disabled={amountUnits === null}
                onClick={() => void createRequest()}
              >
                Create request link
              </Button>
            </>
          )}
        </div>
      </Card>

      <Card>
        <h2 className="text-h2 font-semibold text-text">Share</h2>
        <p className="mt-2 whitespace-pre-line break-words rounded-card bg-surface-2 p-3 text-body text-text">
          {text}
        </p>
        <div className="mt-4">
          <Button full size="lg" onClick={() => void share()}>
            Share
          </Button>
        </div>
      </Card>
    </div>
  );
}
