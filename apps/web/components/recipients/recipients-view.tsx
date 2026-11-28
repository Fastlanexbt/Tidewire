'use client';

import { useRef, useState } from 'react';
import { ButtonLink } from '@/components/ui/button-link';
import { CopyButton } from '@/components/ui/copy-button';
import { EmptyState, ErrorState } from '@/components/ui/empty-state';
import { Dialog } from '@/components/ui/modal';
import { Alert, Button, TextField } from '@/components/ui/primitives';
import { useToast } from '@/components/ui/toast';
import { Table, TBody, Td, Th, THead, Tr } from '@/components/ui/table';
import { PageHeader } from '@/components/app/page-header';
import { api, errorMessage } from '@/lib/api-client';
import type { RecipientView } from '@/lib/api';
import { RecipientForm } from './recipient-form';

interface Page {
  data: RecipientView[];
  nextCursor: string | null;
}

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const countryName = (code: string | null) =>
  code ? (new Intl.DisplayNames(['en'], { type: 'region' }).of(code) ?? code) : '';

/** /app/recipients: search, add, edit and archive (API_SPECIFICATION §4). The first page is loaded on the server. */
export function RecipientsView({ initial }: { initial: Page }) {
  const toast = useToast();
  const [items, setItems] = useState(initial.data);
  const [nextCursor, setNextCursor] = useState(initial.nextCursor);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<'active' | 'archived'>('active');
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [editing, setEditing] = useState<RecipientView | 'new' | null>(null);
  const [archiving, setArchiving] = useState<RecipientView | null>(null);
  const [archiveError, setArchiveError] = useState<string | null>(null);
  const [archiveBusy, setArchiveBusy] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const requestId = useRef(0);

  async function load(next: { q: string; status: 'active' | 'archived' }, cursor?: string) {
    const mine = ++requestId.current;
    setLoading(true);
    setLoadError(null);
    try {
      const params = new URLSearchParams({ status: next.status, limit: '50' });
      if (next.q.trim()) params.set('q', next.q.trim());
      if (cursor) params.set('cursor', cursor);
      const page = await api.get<Page>(`/api/v1/recipients?${params.toString()}`);
      if (mine !== requestId.current) return; // a newer search replaced this one
      setItems((current) => (cursor ? [...current, ...page.data] : page.data));
      setNextCursor(page.nextCursor);
    } catch (e) {
      if (mine === requestId.current) setLoadError(errorMessage(e));
    } finally {
      if (mine === requestId.current) setLoading(false);
    }
  }

  function onSearch(value: string) {
    setQ(value);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void load({ q: value, status }), 300);
  }

  function switchStatus(next: 'active' | 'archived') {
    setStatus(next);
    void load({ q, status: next });
  }

  function saved(recipient: RecipientView) {
    const wasNew = editing === 'new';
    setEditing(null);
    toast(wasNew ? 'Recipient added' : 'Recipient updated');
    void load({ q, status });
    return recipient;
  }

  async function archive() {
    if (!archiving) return;
    setArchiveBusy(true);
    setArchiveError(null);
    try {
      await api.delete(`/api/v1/recipients/${archiving.id}`);
      setArchiving(null);
      toast('Recipient archived');
      void load({ q, status });
    } catch (e) {
      setArchiveError(errorMessage(e));
    } finally {
      setArchiveBusy(false);
    }
  }

  async function restore(recipient: RecipientView) {
    try {
      await api.patch(`/api/v1/recipients/${recipient.id}`, { restore: true });
      toast('Recipient restored');
      void load({ q, status });
    } catch (e) {
      toast(errorMessage(e), 'danger');
    }
  }

  const searching = q.trim() !== '';
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="People"
        title="Recipients"
        description="The people and companies you pay."
        action={
          <Button full={false} onClick={() => setEditing('new')}>
            Add recipient
          </Button>
        }
      />

      <div className="flex flex-wrap items-end gap-4">
        <div className="w-full max-w-sm">
          <TextField
            label="Search recipients"
            type="search"
            placeholder="Name, email or wallet address"
            value={q}
            onChange={(e) => onSearch(e.target.value)}
          />
        </div>
        <div role="group" aria-label="Show" className="flex gap-2 pb-0.5">
          <Button
            full={false}
            size="sm"
            variant={status === 'active' ? 'primary' : 'secondary'}
            aria-pressed={status === 'active'}
            onClick={() => switchStatus('active')}
          >
            Active
          </Button>
          <Button
            full={false}
            size="sm"
            variant={status === 'archived' ? 'primary' : 'secondary'}
            aria-pressed={status === 'archived'}
            onClick={() => switchStatus('archived')}
          >
            Archived
          </Button>
        </div>
      </div>

      <div aria-live="polite" aria-busy={loading}>
        {loadError ? (
          <ErrorState
            description={loadError}
            action={
              <Button full={false} variant="secondary" onClick={() => void load({ q, status })}>
                Try again
              </Button>
            }
          />
        ) : items.length === 0 ? (
          <EmptyState
            title={
              searching
                ? 'No recipients match your search'
                : status === 'archived'
                  ? 'No archived recipients'
                  : 'No recipients yet'
            }
            description={
              searching
                ? 'Try a different name, email or address.'
                : status === 'archived'
                  ? 'Recipients you archive are kept here, and can be restored.'
                  : 'Add the first person or company you pay. You choose them when you send a payment.'
            }
            action={
              status === 'active' && !searching ? (
                <Button full={false} onClick={() => setEditing('new')}>
                  Add recipient
                </Button>
              ) : undefined
            }
          />
        ) : (
          <Table caption="Recipients">
            <THead>
              <tr>
                <Th>Name</Th>
                <Th>Type</Th>
                <Th>Country</Th>
                <Th>Wallet</Th>
                <Th>
                  <span className="sr-only">Actions</span>
                </Th>
              </tr>
            </THead>
            <TBody>
              {items.map((r) => (
                <Tr key={r.id}>
                  <Td primary>
                    <span className="block font-medium text-text">{r.name}</span>
                    {r.email ? (
                      <span className="block text-caption text-text-muted">{r.email}</span>
                    ) : null}
                  </Td>
                  <Td label="Type">{r.type === 'BUSINESS' ? 'Business' : 'Individual'}</Td>
                  <Td label="Country">{countryName(r.country)}</Td>
                  <Td label="Wallet">
                    <span className="inline-flex items-center gap-1">
                      <span
                        className="font-mono text-caption text-text-muted"
                        title={r.walletAddress}
                      >
                        {short(r.walletAddress)}
                      </span>
                      <CopyButton value={r.walletAddress} label="wallet address" />
                    </span>
                  </Td>
                  <Td>
                    <div className="flex flex-wrap justify-end gap-2">
                      {status === 'active' ? (
                        <>
                          <ButtonLink
                            href={`/app/payments/new?recipient=${r.id}`}
                            variant="secondary"
                            size="sm"
                            aria-label={`Pay ${r.name}`}
                          >
                            Pay
                          </ButtonLink>
                          <Button
                            full={false}
                            size="sm"
                            variant="ghost"
                            aria-label={`Edit ${r.name}`}
                            onClick={() => setEditing(r)}
                          >
                            Edit
                          </Button>
                          <Button
                            full={false}
                            size="sm"
                            variant="ghost"
                            aria-label={`Archive ${r.name}`}
                            onClick={() => {
                              setArchiveError(null);
                              setArchiving(r);
                            }}
                          >
                            Archive
                          </Button>
                        </>
                      ) : (
                        <Button
                          full={false}
                          size="sm"
                          variant="secondary"
                          aria-label={`Restore ${r.name}`}
                          onClick={() => void restore(r)}
                        >
                          Restore
                        </Button>
                      )}
                    </div>
                  </Td>
                </Tr>
              ))}
            </TBody>
          </Table>
        )}
      </div>

      {nextCursor ? (
        <div className="flex justify-center">
          <Button
            full={false}
            variant="secondary"
            busy={loading}
            onClick={() => void load({ q, status }, nextCursor)}
          >
            Load more
          </Button>
        </div>
      ) : null}

      <Dialog
        open={editing !== null}
        onClose={() => setEditing(null)}
        title={editing === 'new' ? 'Add recipient' : 'Edit recipient'}
        description={
          editing === 'new'
            ? 'Who you pay, and the wallet that receives the money.'
            : 'Changing the wallet address changes where future payments go.'
        }
      >
        {editing !== null ? (
          <RecipientForm
            key={editing === 'new' ? 'new' : editing.id}
            initial={editing === 'new' ? undefined : editing}
            onSaved={saved}
            onCancel={() => setEditing(null)}
          />
        ) : null}
      </Dialog>

      <Dialog
        open={archiving !== null}
        onClose={() => setArchiving(null)}
        title={`Archive ${archiving?.name ?? 'recipient'}?`}
        description="They disappear from the list and from the send flow. Their past payments stay, and you can restore them."
        footer={
          <>
            <Button full={false} variant="secondary" onClick={() => setArchiving(null)}>
              Keep recipient
            </Button>
            <Button
              full={false}
              variant="destructive"
              busy={archiveBusy}
              onClick={() => void archive()}
            >
              Archive
            </Button>
          </>
        }
      >
        {archiveError ? (
          <Alert>{archiveError}</Alert>
        ) : (
          <p className="text-body text-text-muted">This does not move any money.</p>
        )}
      </Dialog>
    </div>
  );
}
