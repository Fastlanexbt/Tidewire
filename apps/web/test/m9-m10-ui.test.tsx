import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { BatchReview } from '@/components/batches/batch-review';
import { SetupChecklist } from '@/components/dashboard/setup-checklist';
import { niceMax, VolumeChart } from '@/components/dashboard/volume-chart';
import type { RowError } from '@tidewire/core';
import type { BatchValidationView } from '@/lib/api';

/** M9 / M10 presentation, rendered without a browser. */

const money = (units: string, display: string) => ({ units, display });
const ok = (row: number, name: string) => ({
  row,
  name,
  email: '',
  wallet: `0x${String(row).padStart(40, '0')}`,
  amount: '10.00',
  amountDisplay: '10.00',
  reference: '',
  existingRecipient: row % 2 === 0,
  errors: [] as RowError[],
});
const bad = (row: number): ReturnType<typeof ok> => ({
  ...ok(row, `Bad ${row}`),
  wallet: '0x123',
  errors: [
    {
      code: 'invalid_address',
      message: 'This is not a valid wallet address (it starts with 0x and has 40 more characters)',
    },
  ],
});
const validation = (rows: ReturnType<typeof ok>[], errors: number): BatchValidationView => ({
  rows,
  validCount: rows.length - errors,
  errorCount: errors,
  total: money('220000000', '220.00'),
  fee: money('550000', '0.55'),
  senderPays: money('220550000', '220.55'),
  feeBps: 25,
  newRecipients: 11,
});
const render = (v: BatchValidationView) =>
  renderToStaticMarkup(
    <BatchReview
      validation={v}
      fileName="march.csv"
      creating={false}
      error={null}
      onBack={() => {}}
      onCreate={() => {}}
    />,
  );

describe('BatchReview', () => {
  it('shows the errors inline on their rows, an error banner, the toggle, and sends only the ready rows', () => {
    const rows = [ok(2, 'Ada'), bad(3), ok(4, 'Bo'), bad(5), ok(7, 'Cy')];
    const html = render(validation(rows, 2));
    expect(html).toContain('2 rows have problems.');
    expect(html).toContain('They will not be paid');
    expect(html).toContain('This is not a valid wallet address');
    expect(html).toContain('Show only errors');
    expect(html).toContain('Send only the 3 ready rows');
    expect(html).toContain('Upload a different file');
    expect(html).toContain('Ready, new recipient'); // an unknown wallet creates a recipient
    expect(html).toMatch(/Row<\/th>/);
  });

  it('without errors: a success banner, no toggle, "Continue to sign", and the summary with the fee', () => {
    const html = render(validation([ok(2, 'Ada'), ok(3, 'Bo')], 0));
    expect(html).toContain('All 2 rows are ready to pay.');
    expect(html).not.toContain('Show only errors');
    expect(html).toContain('Continue to sign');
    expect(html).toContain('Tidewire fee (0.25%)');
    expect(html).toContain('220.55 USD');
    expect(html).not.toContain('Estimated network fee'); // never invented: it appears only with a trusted estimate
    expect(html).toContain('Batch name');
  });

  it('with no valid row it says so and offers no way to continue', () => {
    const html = render(validation([bad(2)], 1));
    expect(html).toContain('No row is ready to pay yet.');
    expect(html).toMatch(/<button[^>]*disabled[^>]*>[^<]*(<[^>]*>)*Send only the 0 ready rows/);
  });
});

describe('SetupChecklist', () => {
  it('ticks the finished steps and offers the next ones', () => {
    const html = renderToStaticMarkup(
      <SetupChecklist checklist={{ wallet: true, recipient: false, invoice: false }} />,
    );
    expect(html).toContain('1 of 3 done');
    expect(html).toContain('Connect your wallet');
    expect(html).toContain('(done)');
    expect(html).toContain('href="/app/recipients"');
    expect(html).toContain('href="/app/invoices/new"');
    expect(html).not.toContain('href="/onboarding"'); // that step is done
  });
});

describe('VolumeChart', () => {
  it('niceMax gives 1, 2 or 5 × a power of ten, exactly', () => {
    expect(niceMax(0n)).toBe(100_000_000n);
    expect(niceMax(1_000_500_000n)).toBe(2_000_000_000n);
    expect(niceMax(2_000_000_000n)).toBe(2_000_000_000n);
    expect(niceMax(2_000_000_001n)).toBe(5_000_000_000n);
    expect(niceMax(5_000_000_001n)).toBe(10_000_000_000n);
    expect(niceMax(7n)).toBe(10n);
  });

  it('draws a legend, bars with a hover title per day, and the same numbers as a table', () => {
    const series = [
      { date: '2026-11-23', inUnits: '0', outUnits: '0' },
      { date: '2026-11-24', inUnits: '1000500000', outUnits: '250000000' },
    ];
    const html = renderToStaticMarkup(<VolumeChart series={series} />);
    expect(html).toContain('Incoming');
    expect(html).toContain('Outgoing');
    expect(html).toContain('24 Nov: incoming 1,000.50 USD, outgoing 250.00 USD');
    expect(html).toContain('View as a table');
    expect(html).toContain('<td class="t-amount py-1 pr-4 text-right">1,000.50</td>');
    expect(html).toContain('role="img"');
    expect((html.match(/<rect[^>]*rx="2"/g) ?? []).length).toBe(2); // only days with money draw a bar
  });

  it('an empty period says so instead of drawing nothing silently', () => {
    const html = renderToStaticMarkup(
      <VolumeChart series={[{ date: '2026-11-24', inUnits: '0', outUnits: '0' }]} />,
    );
    expect(html).toContain('No completed payments in this period');
  });
});
