'use client';

import { useState } from 'react';
import type { ReactNode } from 'react';
import {
  StatusBadge,
  INVOICE_STATUS_LOOK,
  PAYMENT_STATUS_LOOK,
} from '@/components/app/status-badge';
import type { InvoiceStatus, PaymentStatus } from '@/components/app/status-badge';
import { Badge } from '@/components/ui/badge';
import type { BadgeTone } from '@/components/ui/badge';
import type { ButtonSize, ButtonVariant } from '@/components/ui/button-styles';
import { MoneyInput } from '@/components/ui/money-input';
import { Alert, Button, SelectField, TextareaField, TextField } from '@/components/ui/primitives';

/** Showcase sections for the primitives: buttons, form fields, alerts, badges. Dev-only (/app/_design). */

export function Section({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={id} className="space-y-4">
      <h2 id={id} className="text-h2 font-semibold text-text">
        {title}
      </h2>
      {children}
    </section>
  );
}

const VARIANTS: ButtonVariant[] = ['primary', 'secondary', 'ghost', 'destructive', 'link'];
const SIZES: ButtonSize[] = ['sm', 'md', 'lg'];

export function ButtonsSection() {
  return (
    <Section id="buttons" title="Buttons">
      <div className="space-y-3">
        {VARIANTS.map((variant) => (
          <div key={variant} className="flex flex-wrap items-center gap-3">
            <span className="w-24 text-caption text-text-muted">{variant}</span>
            {SIZES.map((size) => (
              <Button key={size} variant={variant} size={size} full={false}>
                {size === 'sm' ? 'Small' : size === 'md' ? 'Medium' : 'Large'}
              </Button>
            ))}
            <Button variant={variant} full={false} disabled>
              Disabled
            </Button>
            <Button variant={variant} full={false} busy>
              Saving
            </Button>
          </div>
        ))}
      </div>
    </Section>
  );
}

export function FormsSection() {
  const [amount, setAmount] = useState('1,250.50');
  const [empty, setEmpty] = useState('');
  const [bad, setBad] = useState('12.3456789');
  return (
    <Section id="forms" title="Form fields">
      <div className="grid gap-5 sm:grid-cols-2">
        <TextField label="Text field" placeholder="Acme Studio" />
        <TextField
          label="With a hint"
          hint="This is shown to your customers."
          defaultValue="Acme Studio"
        />
        <TextField
          label="With an error"
          error="Enter a valid email address"
          defaultValue="not-an-email"
        />
        <TextField label="Disabled" disabled defaultValue="Locked" />
        <SelectField label="Select" defaultValue="usd">
          <option value="usd">US dollars (QUSDC)</option>
        </SelectField>
        <TextareaField label="Textarea" placeholder="A note for the customer" />
        <MoneyInput
          label="Money input (valid)"
          value={amount}
          onChange={setAmount}
          hint="Parsed when you leave the field."
        />
        <MoneyInput label="Money input (empty)" value={empty} onChange={setEmpty} />
        <MoneyInput
          label="Money input (too many decimals)"
          value={bad}
          onChange={setBad}
          error="At most 6 decimal places are allowed"
        />
        <MoneyInput
          label="Money input (form error)"
          value="9,999.00"
          onChange={() => undefined}
          error="More than your balance"
        />
      </div>
    </Section>
  );
}

export function AlertsSection() {
  return (
    <Section id="alerts" title="Alerts">
      <div className="grid gap-3 sm:grid-cols-2">
        <Alert tone="danger">Danger: something needs your attention.</Alert>
        <Alert tone="warning">Warning: check this before you continue.</Alert>
        <Alert tone="info">Info: a neutral heads-up.</Alert>
        <Alert tone="success">Success: it worked.</Alert>
      </div>
    </Section>
  );
}

const PAYMENT_STATUSES = Object.keys(PAYMENT_STATUS_LOOK) as PaymentStatus[];
const INVOICE_STATUSES = Object.keys(INVOICE_STATUS_LOOK) as InvoiceStatus[];
const TONES: BadgeTone[] = ['neutral', 'info', 'success', 'success-outline', 'warning', 'danger'];

export function BadgesSection() {
  return (
    <Section id="badges" title="Badges and statuses">
      <div className="flex flex-wrap gap-2">
        {TONES.map((tone) => (
          <Badge key={tone} tone={tone}>
            {tone}
          </Badge>
        ))}
      </div>
      <p className="text-caption text-text-muted">
        Payment statuses (one source: status-badge.tsx)
      </p>
      <div className="flex flex-wrap gap-2">
        {PAYMENT_STATUSES.map((status) => (
          <StatusBadge key={status} status={status} />
        ))}
      </div>
      <p className="text-caption text-text-muted">Invoice statuses</p>
      <div className="flex flex-wrap gap-2">
        {INVOICE_STATUSES.map((status) => (
          <StatusBadge key={status} kind="invoice" status={status} />
        ))}
      </div>
    </Section>
  );
}
