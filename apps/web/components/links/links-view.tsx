'use client';

import { useRef, useState } from 'react';
import { PageHeader } from '@/components/app/page-header';
import { QrCode } from '@/components/commerce/qr-code';
import { Badge } from '@/components/ui/badge';
import type { BadgeTone } from '@/components/ui/badge';
import { CopyButton } from '@/components/ui/copy-button';
import { EmptyState, ErrorState } from '@/components/ui/empty-state';
import { Dialog } from '@/components/ui/modal';
import { Button } from '@/components/ui/primitives';
import { Table, TBody, Td, Th, THead, Tr } from '@/components/ui/table';
import { api, errorMessage } from '@/lib/api-client';
import type { LinkView } from '@/lib/api';
import { formatDateTimeUtc } from '@/lib/format';
import { LinkCreateDialog } from './link-create-dialog';

interface Page {
  data: LinkView[];
  nextCursor: string | null;
}

const LOOK: Record<string, { tone: BadgeTone; label: string }> = {
  ACTIVE: { tone: 'success', label: 'Active' },
  PAID: { tone: 'info', label: 'Paid' },
  EXPIRED: { tone: 'neutral', label: 'Expired' },
  DISABLED: { tone: 'neutral', label: 'Disabled' },
};

/** /app/links: the organization's payment links, with copy, QR, disable / enable, and a dialog to create one. */
export function LinksView({
  initial,
  organizationName,
  feeBps,
}: {
  initial: Page;
  organizationName: string;
  feeBps: number | null;
}) {
  const [rows, setRows] = useState(initial.data);
  const [nextCursor, setNextCursor] = useState(initial.nextCursor);
  const [creating, setCreating] = useState(false);
  const [qr, setQr] = useState<LinkView | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const opener = useRef<HTMLElement | null>(null);

  async function toggle(link: LinkView) {
    setBusyId(link.id);
    setError(null);
    try {
      const next = await api.patch<LinkView>(`/api/v1/links/${link.id}`, {
        status: link.status === 'DISABLED' ? 'ACTIVE' : 'DISABLED',
      });
      setRows((current) => current.map((r) => (r.id === next.id ? next : r)));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusyId(null);
    }
  }

  async function loadMore() {
    if (!nextCursor) return;
    setLoadingMore(true);
    try {
      const page = await api.get<Page>(`/api/v1/links?cursor=${encodeURIComponent(nextCursor)}`);
      setRows((current) => [
        ...current,
        ...page.data.filter((p) => !current.some((c) => c.id === p.id)),
      ]);
      setNextCursor(page.nextCursor);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoadingMore(false);
    }
  }

  const newButton = (
    <Button
      full={false}
      onClick={(event) => {
        opener.current = event.currentTarget;
        setCreating(true);
      }}
    >
      New payment link
    </Button>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Collect"
        title="Payment links"
        description="Share a link or QR code. Anyone can pay it from their own wallet."
        action={newButton}
      />

      {error ? <ErrorState description={error} /> : null}
      {rows.length === 0 ? (
        <EmptyState
          title="No payment links yet"
          description="Create a link for a fixed amount: one payment for one customer, or reusable for many."
          action={newButton}
        />
      ) : (
        <Table caption="Payment links">
          <THead>
            <tr>
              <Th>Title</Th>
              <Th>Expires</Th>
              <Th>Status</Th>
              <Th numeric>Payments</Th>
              <Th numeric>Amount</Th>
              <Th>
                <span className="sr-only">Actions</span>
              </Th>
            </tr>
          </THead>
          <TBody>
            {rows.map((link) => {
              const look = LOOK[link.status] ?? { tone: 'neutral' as const, label: link.status };
              return (
                <Tr key={link.id}>
                  <Td primary>
                    <span className="font-medium text-text">{link.title}</span>
                    <span className="block text-caption text-text-muted">
                      {link.singleUse ? 'One payment' : 'Many payments'}
                    </span>
                    <span className="mt-0.5 flex items-center gap-1 text-caption text-text-muted">
                      <span className="max-w-[10rem] truncate">{link.url}</span>
                      <CopyButton value={link.url} label={`link for ${link.title}`} />
                    </span>
                  </Td>
                  <Td label="Expires">
                    <span className="whitespace-nowrap text-text-muted">
                      {link.expiresAt ? formatDateTimeUtc(link.expiresAt) : 'Never'}
                    </span>
                  </Td>
                  <Td label="Status">
                    <Badge tone={look.tone}>{look.label}</Badge>
                  </Td>
                  <Td numeric label="Payments">
                    {link.paymentsCount}
                  </Td>
                  <Td numeric label="Amount">
                    <span className="whitespace-nowrap">{link.amount.display} USD</span>
                  </Td>
                  <Td>
                    <span className="flex justify-end gap-2">
                      <Button full={false} variant="secondary" onClick={() => setQr(link)}>
                        QR<span className="sr-only"> code for {link.title}</span>
                      </Button>
                      {link.status === 'ACTIVE' || link.status === 'DISABLED' ? (
                        <Button
                          full={false}
                          variant="secondary"
                          busy={busyId === link.id}
                          onClick={() => void toggle(link)}
                        >
                          {link.status === 'DISABLED' ? 'Enable' : 'Disable'}
                          <span className="sr-only"> {link.title}</span>
                        </Button>
                      ) : null}
                    </span>
                  </Td>
                </Tr>
              );
            })}
          </TBody>
        </Table>
      )}

      {nextCursor ? (
        <div className="flex justify-center">
          <Button
            full={false}
            variant="secondary"
            busy={loadingMore}
            onClick={() => void loadMore()}
          >
            Load more
          </Button>
        </div>
      ) : null}

      <LinkCreateDialog
        open={creating}
        onClose={() => setCreating(false)}
        onCreated={(link) => setRows((current) => [link, ...current])}
        organizationName={organizationName}
        feeBps={feeBps}
      />

      <Dialog
        open={qr !== null}
        onClose={() => setQr(null)}
        title={qr?.title ?? 'QR code'}
        description="Scan to open the payment page."
        footer={
          <Button full={false} onClick={() => setQr(null)}>
            Done
          </Button>
        }
      >
        {qr ? (
          <div className="flex flex-col items-center gap-3">
            <QrCode value={qr.url} label={`QR code for ${qr.title}`} size={200} />
            <p className="break-all text-center text-caption text-text-muted">{qr.url}</p>
          </div>
        ) : null}
      </Dialog>
    </div>
  );
}
