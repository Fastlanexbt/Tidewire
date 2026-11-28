'use client';

import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { PageHeader } from '@/components/app/page-header';
import { InvoicePaper } from '@/components/commerce/invoice-paper';
import { Card, CardTitle } from '@/components/ui/card';
import { Alert, Button, SelectField, TextareaField, TextField } from '@/components/ui/primitives';
import { api, ApiError, errorMessage } from '@/lib/api-client';
import type { CustomerView, InvoiceDetailView } from '@/lib/api';
import { InvoiceLines } from './invoice-lines';
import { buildPreview } from './preview';
import type { DraftLine } from './preview';

const NEW = '__new__';

/**
 * /app/invoices/new: the editor on the left and the invoice as paper on the right, updating as you type. Customers are
 * picked or created right here. Everything is recomputed on the server when you save: the preview is display only.
 */
export function InvoiceEditor({
  organizationName,
  customers,
  today,
  defaultDue,
}: {
  organizationName: string;
  customers: CustomerView[];
  today: string;
  defaultDue: string;
}) {
  const router = useRouter();
  const [customerId, setCustomerId] = useState(customers[0]?.id ?? NEW);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [addressLine, setAddressLine] = useState('');
  const [taxId, setTaxId] = useState('');
  const [issueDate, setIssueDate] = useState(today);
  const [dueDate, setDueDate] = useState(defaultDue);
  const [lines, setLines] = useState<DraftLine[]>([
    { key: 'line-0', description: '', quantity: '1', unitPrice: '' },
  ]);
  const [discount, setDiscount] = useState('');
  const [taxRate, setTaxRate] = useState('');
  const [notes, setNotes] = useState('');
  const [footer, setFooter] = useState('');
  const [busy, setBusy] = useState<'draft' | 'send' | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const creating = customerId === NEW;
  const picked = customers.find((c) => c.id === customerId);
  const errorFor = (path: string) => fieldErrors[path];

  const preview = useMemo(
    () =>
      buildPreview({
        organizationName,
        customer: creating
          ? { name, email, addressLine, taxId }
          : {
              name: picked?.name ?? '',
              email: picked?.email ?? '',
              addressLine: picked?.addressLine ?? '',
              taxId: picked?.taxId ?? '',
            },
        issueDate,
        dueDate,
        lines,
        discount,
        taxRate,
        notes,
        footer,
      }),
    [
      organizationName,
      creating,
      name,
      email,
      addressLine,
      taxId,
      picked,
      issueDate,
      dueDate,
      lines,
      discount,
      taxRate,
      notes,
      footer,
    ],
  );

  async function submit(event: FormEvent, mode: 'draft' | 'send') {
    event.preventDefault();
    setBusy(mode);
    setFormError(null);
    setFieldErrors({});
    let created: InvoiceDetailView | null = null;
    try {
      created = await api.post<InvoiceDetailView>(
        '/api/v1/invoices',
        {
          ...(creating
            ? { customer: { name, email, addressLine, taxId, type: 'BUSINESS' } }
            : { customerId }),
          issueDate,
          dueDate,
          lineItems: lines.map(({ description, quantity, unitPrice }) => ({
            description,
            quantity,
            unitPrice,
          })),
          discount: discount.trim() === '' ? '0' : discount,
          taxRate: taxRate.trim() === '' ? '0' : taxRate,
          notes,
          footer,
        },
        { idempotent: true },
      );
      if (mode === 'send') await api.post(`/api/v1/invoices/${created.id}/send`, {});
      router.push('/app/invoices');
      router.refresh();
    } catch (e) {
      if (e instanceof ApiError && e.problem.errors?.length) {
        setFieldErrors(Object.fromEntries(e.problem.errors.map((f) => [f.path, f.message])));
        setFormError('Check the highlighted fields.');
      } else if (created) {
        // The draft exists; only the email step failed. Say so instead of making a second invoice by retrying.
        setFormError(
          `${created.number} was saved as a draft, but it was not sent: ${errorMessage(e)}`,
        );
      } else {
        setFormError(errorMessage(e));
      }
      setBusy(null);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Billing"
        title="New invoice"
        description="Add your customer, the line items and a due date."
      />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,28rem)]">
        <form onSubmit={(e) => void submit(e, 'draft')} className="space-y-6" noValidate>
          <Card as="section" className="space-y-4">
            <CardTitle>Customer</CardTitle>
            <SelectField
              label="Bill to"
              value={customerId}
              onChange={(e) => setCustomerId(e.target.value)}
              error={errorFor('customerId')}
            >
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
              <option value={NEW}>New customer…</option>
            </SelectField>
            {creating ? (
              <div className="grid gap-4 sm:grid-cols-2">
                <TextField
                  label="Customer name"
                  value={name}
                  maxLength={120}
                  autoComplete="off"
                  error={errorFor('customer.name')}
                  onChange={(e) => setName(e.target.value)}
                />
                <TextField
                  label="Email"
                  type="email"
                  value={email}
                  autoComplete="off"
                  hint="Needed to email the invoice."
                  error={errorFor('customer.email')}
                  onChange={(e) => setEmail(e.target.value)}
                />
                <TextField
                  label="Address (optional)"
                  value={addressLine}
                  maxLength={200}
                  error={errorFor('customer.addressLine')}
                  onChange={(e) => setAddressLine(e.target.value)}
                />
                <TextField
                  label="Tax ID (optional)"
                  value={taxId}
                  maxLength={60}
                  error={errorFor('customer.taxId')}
                  onChange={(e) => setTaxId(e.target.value)}
                />
              </div>
            ) : null}
          </Card>

          <Card as="section" className="space-y-4">
            <CardTitle>Dates</CardTitle>
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField
                label="Issue date"
                type="date"
                value={issueDate}
                error={errorFor('issueDate')}
                onChange={(e) => setIssueDate(e.target.value)}
              />
              <TextField
                label="Due date"
                type="date"
                value={dueDate}
                min={issueDate}
                error={errorFor('dueDate')}
                onChange={(e) => setDueDate(e.target.value)}
              />
            </div>
          </Card>

          <Card as="section" className="space-y-4">
            <InvoiceLines lines={lines} onChange={setLines} errorFor={errorFor} />
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField
                label="Discount (USD, optional)"
                inputMode="decimal"
                autoComplete="off"
                placeholder="0.00"
                value={discount}
                className="t-amount text-right"
                error={errorFor('discount')}
                onChange={(e) => setDiscount(e.target.value)}
              />
              <TextField
                label="Tax rate (%, optional)"
                inputMode="decimal"
                autoComplete="off"
                placeholder="0"
                value={taxRate}
                className="t-amount text-right"
                error={errorFor('taxRate')}
                onChange={(e) => setTaxRate(e.target.value)}
              />
            </div>
          </Card>

          <Card as="section" className="space-y-4">
            <CardTitle>Notes</CardTitle>
            <TextareaField
              label="Notes (optional)"
              value={notes}
              maxLength={1000}
              error={errorFor('notes')}
              onChange={(e) => setNotes(e.target.value)}
            />
            <TextField
              label="Footer (optional)"
              value={footer}
              maxLength={500}
              hint="Replaces the default line about paying in digital dollars."
              error={errorFor('footer')}
              onChange={(e) => setFooter(e.target.value)}
            />
          </Card>

          <div aria-live="polite">{formError ? <Alert>{formError}</Alert> : null}</div>
          <div className="flex flex-wrap justify-end gap-3">
            <Button
              full={false}
              variant="secondary"
              type="submit"
              busy={busy === 'draft'}
              disabled={busy !== null}
            >
              Save as draft
            </Button>
            <Button
              full={false}
              type="button"
              busy={busy === 'send'}
              disabled={busy !== null}
              onClick={(e) => void submit(e, 'send')}
            >
              Create and send
            </Button>
          </div>
        </form>

        <aside aria-label="Invoice preview" className="lg:sticky lg:top-6 lg:self-start">
          <p className="mb-2 text-caption text-text-muted">
            Preview: this is what your customer sees.
          </p>
          <InvoicePaper paper={preview} />
        </aside>
      </div>
    </div>
  );
}
