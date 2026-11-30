import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { ConfirmStatus } from '@/components/app/confirm-status';
import { HistoryRow } from '@/components/history/history-row';
import { SendDone } from '@/components/payments/send-done';
import { ToastProvider } from '@/components/ui/toast';
import type { HistoryEntryView, PaymentDetailView } from '@/lib/api';
import {
  askAboutRows,
  confirmingKeys,
  MAX_PER_ROUND,
  mergeAnswers,
  paymentIdOf,
  pollDelayMs,
} from '@/lib/confirm/confirming-rows';
import type { ConfirmedPayment, WatchedRow } from '@/lib/confirm/confirming-rows';
import { describeConfirmation, STILL_CONFIRMING_AFTER_MS } from '@/lib/confirm/describe';
import { failureText } from '@/lib/format';

const HASH = `0x${'ab'.repeat(32)}`;
const html = (node: React.ReactNode) => renderToStaticMarkup(<ToastProvider>{node}</ToastProvider>);

describe('what the screen says while a transaction confirms', () => {
  it('(a) confirmed: "Payment completed." and no progress bar', () => {
    for (const status of ['COMPLETED', 'SETTLED_ON_CHAIN']) {
      const v = describeConfirmation({
        status,
        progress: { state: 'applied', events: 1 },
        elapsedMs: 4000,
      });
      expect(v).toMatchObject({ phase: 'completed', headline: 'Payment completed.', step: null });
    }
  });

  it('(b) pending: no receipt yet says "Confirming on QIE" with no count', () => {
    const v = describeConfirmation({
      status: 'SETTLING',
      progress: { state: 'pending' },
      elapsedMs: 5000,
    });
    expect(v).toMatchObject({
      phase: 'confirming',
      headline: 'Confirming on QIE',
      step: null,
      slow: false,
    });
  });

  it('shows the count out of 3 as the server reports it, never above 3', () => {
    for (const n of [0, 1, 2]) {
      const v = describeConfirmation({
        status: 'SETTLING',
        progress: { state: 'confirming', confirmations: n, required: 3 },
        elapsedMs: 1000,
      });
      expect(v.headline).toBe(`Confirming on QIE (${n}/3)`);
      expect(v.step).toEqual({ done: n, of: 3 });
    }
    expect(
      describeConfirmation({
        status: 'SETTLING',
        progress: { state: 'confirming', confirmations: 9, required: 3 },
        elapsedMs: 0,
      }).step,
    ).toEqual({ done: 3, of: 3 });
  });

  it('"applied" alone never claims completion: only the payment status does', () => {
    const v = describeConfirmation({
      status: 'SETTLING',
      progress: { state: 'applied', events: 1 },
      elapsedMs: 0,
    });
    expect(v.phase).toBe('confirming');
    expect(v.headline).not.toMatch(/completed/i);
  });

  it('(c) reverted: the status is Failed, and the reason is in words', () => {
    const v = describeConfirmation({
      status: 'FAILED',
      progress: { state: 'reverted' },
      elapsedMs: 3000,
    });
    expect(v.phase).toBe('failed');
    expect(failureText('reverted', 'The transaction reverted on chain')).toMatch(
      /rejected this transaction/,
    );
    expect(failureText('tx_not_found', null)).toMatch(/never confirmed/);
  });

  it('(d) timeout: after 2 minutes with no receipt it says "Still confirming. This can take a moment."', () => {
    const before = describeConfirmation({
      status: 'SETTLING',
      progress: { state: 'pending' },
      elapsedMs: STILL_CONFIRMING_AFTER_MS - 1,
    });
    expect(before.slow).toBe(false);
    const after = describeConfirmation({
      status: 'SETTLING',
      progress: { state: 'pending' },
      elapsedMs: STILL_CONFIRMING_AFTER_MS,
    });
    expect(after).toMatchObject({
      slow: true,
      headline: 'Still confirming. This can take a moment.',
    });
    // With a receipt that is simply a few blocks short, the count keeps showing instead.
    expect(
      describeConfirmation({
        status: 'SETTLING',
        progress: { state: 'confirming', confirmations: 1, required: 3 },
        elapsedMs: 600_000,
      }).headline,
    ).toBe('Confirming on QIE (1/3)');
  });

  it('the Confirm status draws the count, the bar and, once slow, the Transaction ID', () => {
    const confirming = describeConfirmation({
      status: 'SETTLING',
      progress: { state: 'confirming', confirmations: 1, required: 3 },
      elapsedMs: 1000,
    });
    const a = html(<ConfirmStatus view={confirming} txHash={HASH} />);
    expect(a).toContain('Confirming on QIE (1/3)');
    expect(a).toContain('role="progressbar"');
    expect(a).toContain('aria-valuenow="1"');
    expect(a).toContain('aria-valuemax="3"');
    expect(a).toContain('aria-live="polite"');
    expect(a).not.toContain('Transaction ID'); // not shown until it is slow, so the happy path stays calm

    const slow = describeConfirmation({
      status: 'SETTLING',
      progress: { state: 'pending' },
      elapsedMs: 130_000,
    });
    const b = html(<ConfirmStatus view={slow} txHash={HASH} />);
    expect(b).toContain('Still confirming. This can take a moment.');
    expect(b).toContain('Transaction ID');
    expect(b).not.toContain('role="progressbar"');

    const failed = describeConfirmation({ status: 'FAILED', progress: null, elapsedMs: 0 });
    const c = html(
      <ConfirmStatus view={failed} txHash={HASH} failure={failureText('reverted', null)} />,
    );
    expect(c).toContain('Failed');
    expect(c).toContain('The network rejected this transaction');
  });
});

describe('the success screen after Send', () => {
  const payment = (status: string): PaymentDetailView =>
    ({
      id: 'p1',
      status,
      amount: { units: '1670000', display: '1.67' },
      tokenSymbol: 'QUSDC',
      recipient: { id: 'r1', name: 'Ada Okafor' },
      counterparty: 'Ada Okafor',
      beneficiaryAddress: '0x2EA7C820e68f32A7b48b5E73454bcCA93A2F1603',
      txHash: HASH,
      failureCode: null,
      failureMessage: null,
      events: [],
      times: {},
    }) as unknown as PaymentDetailView;

  it('shows the amount, the recipient, the Transaction ID and a Done button while confirming', () => {
    const out = html(<SendDone initial={payment('SETTLING')} onAnother={() => undefined} />);
    expect(out).toContain('1.67 QUSDC');
    expect(out).toContain('Ada Okafor');
    expect(out).toContain('Confirming on QIE');
    expect(out).toContain('>Done<');
    expect(out).toContain('Transaction ID');
  });

  it('says "Payment completed." once the server says COMPLETED', () => {
    const out = html(<SendDone initial={payment('COMPLETED')} onAnother={() => undefined} />);
    expect(out).toContain('Payment completed.');
    expect(out).not.toContain('Confirming on QIE');
  });

  it('a failed payment says Failed with the reason', () => {
    const failed = { ...payment('FAILED'), failureCode: 'reverted' };
    const out = html(<SendDone initial={failed} onAnother={() => undefined} />);
    expect(out).toContain('Failed');
    expect(out).toContain('The network rejected this transaction');
  });
});

describe('History and Home: rows that say Confirming', () => {
  const row = (key: string, status: string, over: Partial<WatchedRow> = {}): WatchedRow => ({
    key,
    type: 'SENT',
    status,
    txHash: HASH,
    ...over,
  });
  const answer = (status: string): ConfirmedPayment => ({
    progress: { state: 'confirming', confirmations: 2, required: 3 },
    payment: { status, txHash: HASH },
  });

  it('watches only payments in SETTLING (not requests, not finished rows)', () => {
    const rows = [
      row('payment:a', 'SETTLING'),
      row('payment:b', 'COMPLETED'),
      row('request:c', 'SETTLING', { type: 'REQUEST' }),
      row('payment:d', 'FAILED'),
      row('payment:e', 'SETTLING', { type: 'RECEIVED' }),
    ];
    expect(confirmingKeys(rows)).toEqual(['payment:a', 'payment:e']);
    expect(paymentIdOf('payment:xyz')).toBe('xyz');
    expect(paymentIdOf('request:xyz')).toBeNull();
  });

  it('asks about at most 5 rows a round and drops a failed question instead of failing the round', async () => {
    const post = vi.fn(async (id: string) => {
      if (id === 'bad') throw new Error('network');
      return answer('SETTLING');
    });
    const keys = ['payment:bad', ...Array.from({ length: 9 }, (_, i) => `payment:p${i}`)];
    const answered = await askAboutRows(keys, post);
    expect(post).toHaveBeenCalledTimes(MAX_PER_ROUND);
    expect(answered.map(([key]) => key)).toEqual([
      'payment:p0',
      'payment:p1',
      'payment:p2',
      'payment:p3',
    ]);
  });

  it('an answer turns the row Completed and the polling stops by itself when nothing is confirming', () => {
    const rows = [row('payment:a', 'SETTLING', { txHash: null }), row('payment:b', 'SETTLING')];
    expect(confirmingKeys(rows)).toHaveLength(2);
    const next = mergeAnswers(rows, [
      ['payment:a', answer('COMPLETED')],
      ['payment:b', answer('COMPLETED')],
    ]);
    expect(next.map((r) => r.status)).toEqual(['COMPLETED', 'COMPLETED']);
    expect(next[0]?.txHash).toBe(HASH);
    expect(confirmingKeys(next)).toEqual([]); // the hook's `active` is now false: no further request
  });

  it('a payment that just failed brings its reason into the row (no reload needed)', () => {
    const rows = [row('payment:a', 'SETTLING')];
    const next = mergeAnswers(rows, [
      [
        'payment:a',
        {
          progress: { state: 'reverted' },
          payment: { status: 'FAILED', txHash: HASH, failureCode: 'reverted' },
        },
      ],
    ]);
    expect(next[0]).toMatchObject({ status: 'FAILED', failureCode: 'reverted' });
  });

  it('a row nobody answered for is returned untouched (same object)', () => {
    const rows = [row('payment:a', 'SETTLING'), row('payment:b', 'SETTLING')];
    const next = mergeAnswers(rows, [['payment:a', answer('COMPLETED')]]);
    expect(next[1]).toBe(rows[1]);
  });

  it('asks every 2 seconds, then every 5 once it has waited 2 minutes', () => {
    expect(pollDelayMs(0)).toBe(2_000);
    expect(pollDelayMs(119_999)).toBe(2_000);
    expect(pollDelayMs(120_000)).toBe(5_000);
  });

  it('a Confirming row shows how far along it is (1/3) next to its badge', () => {
    const entry: HistoryEntryView = {
      key: 'payment:p1',
      type: 'SENT',
      at: '2026-11-29T10:30:00.000Z',
      counterparty: { name: 'Ada', email: null, address: null },
      detail: null,
      amount: { units: '1670000', display: '1.67' },
      tokenSymbol: 'QUSDC',
      chainId: 1990,
      status: 'SETTLING',
      txHash: HASH,
      failureCode: null,
    };
    const withCount = html(
      <ul>
        <HistoryRow
          entry={entry}
          progress={{ state: 'confirming', confirmations: 1, required: 3 }}
        />
      </ul>,
    );
    expect(withCount).toContain('Confirming on QIE');
    expect(withCount).toContain('1/3');
    const completed = html(
      <ul>
        <HistoryRow
          entry={{ ...entry, status: 'COMPLETED' }}
          progress={{ state: 'confirming', confirmations: 1, required: 3 }}
        />
      </ul>,
    );
    expect(completed).not.toContain('1/3'); // a finished row never shows a count
  });
});
