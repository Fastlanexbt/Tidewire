import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { AddressDisplay } from '@/components/app/address-display';
import { ConfirmationPanel } from '@/components/app/confirmation-panel';
import { MORE_ITEMS, NAV_ITEMS, sectionTitle, TAB_ITEMS } from '@/components/app/nav';
import { StatTile } from '@/components/app/stat-tile';
import {
  INVOICE_STATUS_LOOK,
  PAYMENT_STATUS_LOOK,
  StatusBadge,
} from '@/components/app/status-badge';
import { BADGE_TOKEN_PAIRS } from '@/components/ui/badge';
import { Table, TBody, Td, Th, THead, Tr } from '@/components/ui/table';
import { ToastProvider } from '@/components/ui/toast';
import { buildCheckoutChecks } from '@/lib/checkout/checks';
import { contrast, tokenColor } from './contrast';

/** Reskin phase 2: the shared app patterns (docs/DESIGN_SYSTEM.md, "Reskin phase 1 and 2"). */

const web = path.resolve(import.meta.dirname, '..');
const read = (p: string) => readFileSync(path.join(web, p), 'utf8');
const tokens = read('app/tokens.css');

describe('status chips: one map, a label AND an icon each, and every tone passes AA', () => {
  it('every payment and invoice status has a label, a tone and an icon (never colour alone)', () => {
    for (const look of [
      ...Object.values(PAYMENT_STATUS_LOOK),
      ...Object.values(INVOICE_STATUS_LOOK),
    ]) {
      expect(look.label.length).toBeGreaterThan(2);
      expect(look.icon).toBeTruthy();
    }
  });

  it('renders the text label, and an icon (a still one, or the pulsing dot while confirming)', () => {
    const done = renderToStaticMarkup(<StatusBadge status="COMPLETED" />);
    expect(done).toContain('Completed');
    expect(done).toContain('<svg');
    const confirming = renderToStaticMarkup(<StatusBadge status="SETTLING" />);
    expect(confirming).toContain('Confirming on QIE');
    expect(confirming).toContain('tw-pulse-dot');
    expect(renderToStaticMarkup(<StatusBadge kind="invoice" status="OVERDUE" />)).toContain(
      'Overdue',
    );
  });

  it('covers the statuses the brief lists: draft, sent, pending on-chain, paid, overdue, expired, failed, cancelled, refunded', () => {
    const labels = [
      ...Object.values(PAYMENT_STATUS_LOOK),
      ...Object.values(INVOICE_STATUS_LOOK),
    ].map((l) => l.label);
    for (const wanted of [
      'Draft',
      'Sent',
      'Confirming on QIE',
      'Paid',
      'Overdue',
      'Expired',
      'Failed',
      'Cancelled',
      'Refunded',
    ]) {
      expect(labels, wanted).toContain(wanted);
    }
  });

  it('the text on every chip tone is at least 4.5:1 against its fill (computed from tokens.css)', () => {
    for (const [tone, [fg, bg]] of Object.entries(BADGE_TOKEN_PAIRS)) {
      expect(
        contrast(tokenColor(tokens, fg), tokenColor(tokens, bg)),
        `${tone}: ${fg} on ${bg}`,
      ).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe('stat tile, address display and confirmation panel', () => {
  it('a stat tile is a definition (label, then the amount) with a unit and a helper', () => {
    const html = renderToStaticMarkup(
      <dl>
        <StatTile label="Received this month" value="1,250.00" unit="USD" helper="3 payments" />
      </dl>,
    );
    expect(html).toContain('<dt');
    expect(html).toMatch(/Received this month<\/dt><dd[^>]*>1,250\.00/);
    expect(html).toContain('USD');
    expect(html).toContain('3 payments');
    expect(html).toContain('t-eyebrow');
    expect(html).toContain('t-amount-lg');
  });

  it('an attention tile tints the amount for something that needs action', () => {
    expect(
      renderToStaticMarkup(
        <dl>
          <StatTile label="Overdue" value="40.00" tone="attention" />
        </dl>,
      ),
    ).toContain('text-danger-600');
  });

  it('an address is shortened in mono with a copy button, the full value kept for copying and reading aloud', () => {
    const address = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';
    const html = renderToStaticMarkup(
      <ToastProvider>
        <AddressDisplay value={address} />
      </ToastProvider>,
    );
    expect(html).toContain('0x7099…79C8');
    expect(html).toContain('font-mono');
    expect(html).toContain('Wallet address');
    expect(html).toContain(address); // in the title, for hover and assistive technology
  });

  it('a transaction hash is labelled as a Transaction ID', () => {
    const hash = `0x${'ab'.repeat(32)}`;
    const html = renderToStaticMarkup(
      <ToastProvider>
        <AddressDisplay value={hash} kind="transaction" />
      </ToastProvider>,
    );
    expect(html).toContain('Transaction ID');
    expect(html).toContain('0xabab…abab');
  });

  it('the confirmation panel lists the rows and counts passed checks; a failed check says so in words', () => {
    const html = renderToStaticMarkup(
      <ConfirmationPanel
        rows={[
          { label: 'Pay to', value: 'Acme' },
          { label: 'You pay', value: '10.00 USD', strong: true },
        ]}
        checks={[
          { label: 'The token is the verified QUSDC', ok: true },
          { label: 'Your wallet is on QIE Mainnet', ok: false, detail: 'Switch your wallet.' },
        ]}
      />,
    );
    expect(html).toContain('Pay to');
    expect(html).toContain('1 of 2 checks passed');
    expect(html).toContain(': passed');
    expect(html).toContain(': failed');
    expect(html).toContain('Switch your wallet.');
  });
});

describe('the checkout checks are computed from real values', () => {
  const base = {
    note: { kind: 'verified' as const, text: 'Verified QUSDC on QIE Mainnet' },
    tokenSymbol: 'QUSDC',
    merchantAddress: '0x70997970C51812dc3A010C7d01b50e0d17dc79C8',
    amountUnits: 10_000_000n,
    walletReady: true,
    walletConnected: true,
    networkName: 'QIE Mainnet',
    payingSelf: false,
  };

  it('all pass for a verified token, a known merchant and a wallet on the right network', () => {
    const checks = buildCheckoutChecks(base);
    expect(checks).toHaveLength(4);
    expect(checks.every((c) => c.ok)).toBe(true);
  });

  it('an unverified token fails with the reason', () => {
    const checks = buildCheckoutChecks({
      ...base,
      note: {
        kind: 'unverified',
        text: 'This is not the QUSDC address Tidewire expects. Do not pay.',
      },
    });
    expect(checks[0]).toMatchObject({ ok: false });
    expect(checks[0]?.detail).toMatch(/Do not pay/);
  });

  it('paying from the merchant’s own wallet fails the recipient check; a wrong network fails the network check', () => {
    expect(buildCheckoutChecks({ ...base, payingSelf: true }).some((c) => !c.ok)).toBe(true);
    const wrong = buildCheckoutChecks({ ...base, walletReady: false });
    expect(wrong.find((c) => /wallet is on/.test(c.label))?.ok).toBe(false);
  });

  it('without a wallet connected there is no wallet check yet (nothing is claimed that is not known)', () => {
    const checks = buildCheckoutChecks({ ...base, walletConnected: false, walletReady: false });
    expect(checks.find((c) => /wallet is on/.test(c.label))).toBeUndefined();
  });

  it('the local test token is named as such, not as verified', () => {
    const checks = buildCheckoutChecks({
      ...base,
      note: { kind: 'test', text: 'Test token on a local network. It is not real money.' },
    });
    expect(checks[0]?.label).toMatch(/local test token/);
  });
});

describe('navigation: the phone tab bar and the More sheet', () => {
  it('has four tabs (Overview, Payments, Invoices, Links) and everything else under More', () => {
    expect(TAB_ITEMS.map((i) => i.label)).toEqual(['Overview', 'Payments', 'Invoices', 'Links']);
    expect(MORE_ITEMS.map((i) => i.label)).toEqual(['Batch payouts', 'Recipients', 'Swap']);
    expect([...TAB_ITEMS, ...MORE_ITEMS].map((i) => i.href).sort()).toEqual(
      NAV_ITEMS.map((i) => i.href).sort(),
    );
  });

  it('names the section for the top bar', () => {
    expect(sectionTitle('/app')).toBe('Overview');
    expect(sectionTitle('/app/payments')).toBe('Payments');
    expect(sectionTitle('/app/payments/new')).toBe('Send payment');
    expect(sectionTitle('/app/invoices/new')).toBe('New invoice');
    expect(sectionTitle('/app/links')).toBe('Payment links');
  });
});

describe('tables become stacked cards on phones', () => {
  it('cells carry their column name, the row title is marked, and the stacking class is on the table', () => {
    const html = renderToStaticMarkup(
      <Table caption="Payments">
        <THead>
          <tr>
            <Th>Counterparty</Th>
            <Th numeric>Amount</Th>
          </tr>
        </THead>
        <TBody>
          <Tr>
            <Td primary>Acme</Td>
            <Td numeric label="Amount">
              10.00 USD
            </Td>
          </Tr>
        </TBody>
      </Table>,
    );
    expect(html).toContain('tw-stack');
    expect(html).toContain('data-primary');
    expect(html).toContain('data-label="Amount"');
  });

  it('the stylesheet hides the header, stacks the rows and prints cleanly', () => {
    const css = read('app/app-ui.css');
    expect(css).toMatch(/@media \(max-width: 1023px\)[\s\S]*\.tw-stack thead/);
    expect(css).toContain('attr(data-label)');
    expect(css).toMatch(/@media print[\s\S]*@page[\s\S]*size: A4/);
    expect(css).toContain('.tw-no-print');
  });

  it('every real table in the app labels its cells (no unlabelled columns on a phone)', () => {
    for (const file of [
      'components/payments/payments-view.tsx',
      'components/invoices/invoices-view.tsx',
      'components/links/links-view.tsx',
      'components/recipients/recipients-view.tsx',
      'components/batches/batches-view.tsx',
      'components/batches/batch-status.tsx',
      'components/batches/batch-review.tsx',
      'components/dashboard/dashboard-view.tsx',
    ]) {
      expect(read(file), file).toMatch(/<Td( numeric)? (label=|primary)/);
    }
  });
});

describe('flat functional UI and tokens only', () => {
  const walk = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const full = path.join(dir, name);
      return statSync(full).isDirectory() ? walk(full) : /\.tsx?$/.test(name) ? [full] : [];
    });
  const strip = (s: string) =>
    s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

  it('no hex colours in any component or page (the document preview and the QR code use tokens too)', () => {
    for (const dir of ['components', 'app']) {
      for (const file of walk(path.join(web, dir))) {
        const src = strip(readFileSync(file, 'utf8')).replace(/href=\{?[`'"][^`'"]*#[\w-]+/g, '');
        expect(src, file).not.toMatch(/#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b(?![\w-])|rgba?\(/);
      }
    }
  });

  it('app pages and the shell use the radius scale and pill buttons (no old rounded-md buttons)', () => {
    for (const file of [
      'components/app/app-shell.tsx',
      'components/app/wallet-chip.tsx',
      'components/payments/payments-view.tsx',
      'components/invoices/invoices-view.tsx',
    ]) {
      expect(read(file), file).not.toMatch(/rounded-md/);
    }
  });
});
