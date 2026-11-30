import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  counterpartyText,
  EMPTY_TEXT,
  historyHref,
  HISTORY_PAGE_SIZE,
  HISTORY_TABS,
  parseHistoryFilter,
} from '@/components/history/history-labels';
import { HistoryRow } from '@/components/history/history-row';
import { HistoryTabs } from '@/components/history/history-tabs';
import { INDIVIDUAL_NAV_ITEMS } from '@/components/app/individual-nav';
import { NAV_ITEMS } from '@/components/app/nav';
import { ToastProvider } from '@/components/ui/toast';
import type { HistoryEntryView } from '@/lib/api';

const HASH = `0x${'ab'.repeat(32)}`;
const ADDRESS = '0x1234567890abcdef1234567890abcdef12345678';

function entry(over: Partial<HistoryEntryView> = {}): HistoryEntryView {
  return {
    key: 'payment:p1',
    type: 'SENT',
    at: '2026-11-24T10:30:00.000Z',
    counterparty: { name: null, email: null, address: ADDRESS },
    detail: null,
    amount: { units: '12060000', display: '12.06' },
    tokenSymbol: 'QUSDC',
    chainId: 1990,
    status: 'COMPLETED',
    txHash: HASH,
    failureCode: null,
    ...over,
  };
}

const row = (e: HistoryEntryView) =>
  renderToStaticMarkup(
    <ToastProvider>
      <ul>
        <HistoryRow entry={e} />
      </ul>
    </ToastProvider>,
  );

describe('the history tabs', () => {
  it('are All, Sent, Received, Requests, in that order, 20 to a page', () => {
    expect(HISTORY_TABS.map((t) => t.label)).toEqual(['All', 'Sent', 'Received', 'Requests']);
    expect(HISTORY_PAGE_SIZE).toBe(20);
  });

  it('link to /app/history?filter=… and mark only the current one', () => {
    const html = renderToStaticMarkup(<HistoryTabs current="received" />);
    expect(html).toContain('href="/app/history"');
    expect(html).toContain('href="/app/history?filter=sent"');
    expect(html).toContain('href="/app/history?filter=received"');
    expect(html).toContain('href="/app/history?filter=requests"');
    expect(html.match(/aria-current="page"/g)).toHaveLength(1);
    expect(html).toMatch(/aria-current="page"[^>]*>Received</);
    expect(historyHref('all')).toBe('/app/history');
  });

  it('read ?filter= safely: anything unknown is All', () => {
    expect(parseHistoryFilter('sent')).toBe('sent');
    expect(parseHistoryFilter(['requests', 'sent'])).toBe('requests');
    for (const bad of [undefined, '', 'SENT', 'everything', "sent'--"])
      expect(parseHistoryFilter(bad), String(bad)).toBe('all');
  });

  it('each tab has its own empty-state sentence', () => {
    expect(EMPTY_TEXT.sent.title).toBe('No sent payments yet');
    expect(EMPTY_TEXT.received.title).toBe('No received payments yet');
    expect(EMPTY_TEXT.requests.title).toBe('No payment requests yet');
    expect(EMPTY_TEXT.all.title).toBe('No activity yet');
  });
});

describe('a history row', () => {
  it('sent: red minus amount, an arrow-up type, a status badge and the explorer link', () => {
    const html = row(entry());
    expect(html).toContain('text-danger-600');
    expect(html).toContain('−12.06 QUSDC');
    expect(html).toContain('M12 19V5M5 12l7-7 7 7'); // arrow up
    expect(html).toContain('>Sent<'); // the icon's text alternative
    expect(html).toContain('Completed');
    expect(html).toContain(`href="https://mainnet.qie.digital/tx/${HASH}"`);
    expect(html).toContain('rel="noreferrer noopener"');
    expect(html).toContain('View Transaction ID');
    expect(html).toMatch(/datetime="2026-11-24T10:30:00\.000Z"/i);
  });

  it('received: green plus amount and an arrow-down type', () => {
    const html = row(
      entry({
        type: 'RECEIVED',
        counterparty: { name: 'Acme Studio', email: 'ap@acme.example', address: null },
      }),
    );
    expect(html).toContain('text-success-600');
    expect(html).toContain('+12.06 QUSDC');
    expect(html).toContain('M12 5v14M19 12l-7 7-7-7');
    expect(html).toContain('Acme Studio');
    expect(html).toContain('ap@acme.example');
  });

  it('request: a link icon, the title, no sign and no explorer link', () => {
    const html = row(
      entry({
        type: 'REQUEST',
        detail: 'Logo design',
        status: 'ACTIVE',
        txHash: null,
        chainId: 0,
        counterparty: { name: null, email: null, address: null },
      }),
    );
    expect(html).toContain('Logo design');
    expect(html).toContain('Awaiting payment');
    expect(html).not.toContain('−');
    expect(html).not.toContain('+12.06');
    expect(html).not.toContain('QIE Explorer');
  });

  it('shows Pending and Failed in words, with the same badges as the Payments page', () => {
    expect(row(entry({ status: 'SETTLING' }))).toContain('Confirming on QIE');
    expect(row(entry({ status: 'FAILED' }))).toContain('Failed');
  });

  it('says WHY a payment failed, in words, right in the row', () => {
    const reverted = row(entry({ status: 'FAILED', failureCode: 'reverted' }));
    expect(reverted).toContain('The network rejected this transaction');
    expect(row(entry({ status: 'FAILED', failureCode: 'tx_not_found' }))).toContain(
      'never confirmed this transaction',
    );
    expect(row(entry({ status: 'UNDER_REVIEW', failureCode: 'settlement_mismatch' }))).toContain(
      'under review',
    );
    // A payment that did not fail never shows a reason, whatever the code says.
    expect(row(entry({ status: 'COMPLETED', failureCode: 'reverted' }))).not.toContain(
      'rejected this transaction',
    );
    expect(row(entry({ status: 'FAILED', failureCode: null }))).not.toContain(
      'rejected this transaction',
    );
  });

  it('has no explorer link on the local chain (there is no explorer there)', () => {
    expect(row(entry({ chainId: 31337 }))).not.toContain('QIE Explorer');
  });

  it('the stacked card never needs sideways scrolling: cells wrap and truncate, the row is a grid', () => {
    const html = row(entry());
    expect(html).toContain('grid-cols-[minmax(0,1fr)_auto]');
    expect(html).toContain('truncate');
    expect(html).not.toContain('overflow-x');
  });
});

describe('who the other side is', () => {
  it('prefers a name, then an email, then a shortened address (0x1234…5678)', () => {
    expect(
      counterpartyText(
        entry({ counterparty: { name: 'Chidi', email: 'c@x.test', address: ADDRESS } }),
      ),
    ).toMatchObject({ primary: 'Chidi', secondary: 'c@x.test' });
    expect(
      counterpartyText(
        entry({ counterparty: { name: null, email: 'c@x.test', address: ADDRESS } }),
      ),
    ).toMatchObject({
      primary: 'c@x.test',
      secondary: '0x1234…5678',
      addressLine: 'secondary',
      copyAddress: ADDRESS,
    });
    expect(counterpartyText(entry())).toMatchObject({
      primary: '0x1234…5678',
      addressLine: 'primary',
      copyAddress: ADDRESS,
    });
    // A name with an email shows no address at all, so nothing is drawn in the address font.
    expect(
      counterpartyText(
        entry({ counterparty: { name: 'Chidi', email: 'c@x.test', address: ADDRESS } }),
      ),
    ).toMatchObject({ addressLine: null, copyAddress: null });
  });

  it('draws only a real address in the address font: a description beside an address stays in the normal font', () => {
    const html = row(
      entry({ detail: 'Rent share', counterparty: { name: null, email: null, address: ADDRESS } }),
    );
    expect(html).toContain('font-mono');
    expect(html.match(/font-mono/g)).toHaveLength(1);
    expect(html).toContain('Rent share');
  });

  it('says what it is when nothing is known', () => {
    const none = { name: null, email: null, address: null };
    expect(counterpartyText(entry({ counterparty: none })).primary).toBe('Payment sent');
    expect(counterpartyText(entry({ type: 'RECEIVED', counterparty: none })).primary).toBe(
      'Payment received',
    );
  });
});

describe('the Individual navigation', () => {
  it('lists Home, Send, Receive, Swap and History only, and none of the Business pages', () => {
    expect(INDIVIDUAL_NAV_ITEMS.map((i) => [i.label, i.href])).toEqual([
      ['Home', '/home'],
      ['Send', '/send'],
      ['Receive', '/receive'],
      ['Swap', '/swap'],
      ['History', '/app/history'],
    ]);
    const business = new Set(NAV_ITEMS.map((i) => i.href));
    expect(INDIVIDUAL_NAV_ITEMS.some((i) => business.has(i.href))).toBe(false);
  });
});
