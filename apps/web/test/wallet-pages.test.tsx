import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { AddCash } from '@/components/home/add-cash';
import { BalanceCard } from '@/components/home/balance-card';
import { RecentActivity } from '@/components/home/recent-activity';
import { shareText } from '@/components/receive/share-text';
import { RecipientStep } from '@/components/send/recipient-step';
import { ToastProvider } from '@/components/ui/toast';
import type { HistoryEntryView, WalletHomeView } from '@/lib/api';

/** The Individual home, Add cash and the Send/Receive text, rendered as the person sees them. */

const ADDRESS = '0x1234567890abcdef1234567890abcdef12345678';
const wallet = (over: Partial<WalletHomeView> = {}): WalletHomeView => ({
  primary: { address: ADDRESS, label: 'QIE Wallet', chainId: 1990 },
  walletCount: 1,
  qusdc: { units: '12500000', display: '12.50' },
  qie: '3.2100',
  tokenSymbol: 'QUSDC',
  ...over,
});
const html = (node: React.ReactNode) => renderToStaticMarkup(<ToastProvider>{node}</ToastProvider>);

describe('the balance card', () => {
  it('shows QUSDC and QIE and the primary wallet address, shortened, with a copy button', () => {
    const out = html(<BalanceCard view={wallet()} />);
    expect(out).toContain('12.50');
    expect(out).toContain('3.2100');
    expect(out).toContain('QUSDC');
    expect(out).toContain('0x1234…5678');
    expect(out).not.toContain(`>${ADDRESS}<`); // only the shortened form is drawn
    expect(out).toContain('Copy wallet address');
    expect(out).toContain('size-11'); // a 44px copy target
  });

  it('a balance that could not be read is "Unavailable", never zero', () => {
    const out = html(<BalanceCard view={wallet({ qusdc: null, qie: null })} />);
    expect(out.match(/Unavailable/g)).toHaveLength(2);
    expect(out).not.toContain('0.00');
  });

  it('says how many wallets the balances add up across', () => {
    expect(html(<BalanceCard view={wallet({ walletCount: 2 })} />)).toContain('across 2 wallets');
    expect(html(<BalanceCard view={wallet()} />)).not.toContain('across 1');
  });

  it('with no wallet it says so and offers to connect one (no balance is invented)', () => {
    const out = html(
      <BalanceCard view={wallet({ primary: null, walletCount: 0, qusdc: null, qie: null })} />,
    );
    expect(out).toContain('No wallet connected yet');
    expect(out).toContain('href="/onboarding"');
    expect(out).not.toContain('Unavailable');
  });
});

describe('Add cash', () => {
  it('is a guide: the address with a QR code, the steps, the network warning, and the swap button', () => {
    const out = html(<AddCash address={ADDRESS} tokenSymbol="QUSDC" />);
    expect(out).toContain('Add funds to your wallet');
    expect(out).toContain(ADDRESS);
    expect(out).toContain('QR code of your wallet address');
    expect(out).toContain('QIE Mainnet');
    expect(out).toContain('Only send QUSDC and QIE on QIE Mainnet to this address');
    expect(out).toMatch(/href="\/swap"[^>]*>Swap QIE for QUSDC</);
  });

  it('promises nothing Tidewire does not do', () => {
    const out = html(<AddCash address={ADDRESS} tokenSymbol="QUSDC" />);
    expect(out).toContain('does not sell crypto or take card or bank payments');
    for (const promise of [
      /buy (crypto|QUSDC) with (a )?card/i,
      /instant/i,
      /bank transfer/i,
      /deposit/i,
      /on-?ramp/i,
    ]) {
      expect(out, String(promise)).not.toMatch(promise);
    }
  });

  it('is a full-screen sheet on a phone and a dialog from md up', () => {
    const out = html(<AddCash address={ADDRESS} tokenSymbol="QUSDC" />);
    expect(out).toContain('max-md:h-dvh');
    expect(out).toContain('max-md:w-full');
    expect(out).toContain('max-md:overflow-y-auto');
    expect(out).toContain('max-w-lg'); // the centered dialog from md up
  });

  it('without a wallet it asks to connect one instead of showing an address', () => {
    const out = html(<AddCash address={null} tokenSymbol="QUSDC" />);
    expect(out).toContain('You need a wallet before you can add funds');
    expect(out).toContain('href="/onboarding"');
    expect(out).not.toContain('QR code of your wallet address');
  });
});

const entry = (over: Partial<HistoryEntryView> = {}): HistoryEntryView => ({
  key: 'payment:1',
  type: 'RECEIVED',
  at: '2026-11-24T10:30:00.000Z',
  counterparty: { name: 'Chidi', email: null, address: null },
  detail: null,
  amount: { units: '5000000', display: '5.00' },
  tokenSymbol: 'QUSDC',
  chainId: 1990,
  status: 'COMPLETED',
  txHash: null,
  ...over,
});

describe('recent activity', () => {
  it('lists the items it is given and links to all of History', () => {
    const out = html(
      <RecentActivity
        entries={[
          entry(),
          entry({ key: 'payment:2', counterparty: { name: 'Ada', email: null, address: null } }),
        ]}
      />,
    );
    expect(out).toContain('Recent activity');
    expect(out).toContain('Chidi');
    expect(out).toContain('Ada');
    expect(out).toMatch(/href="\/app\/history"[^>]*>View all</);
  });

  it('has an empty state with the two next steps', () => {
    const out = html(<RecentActivity entries={[]} />);
    expect(out).toContain('No activity yet');
    expect(out).toContain('href="/send"');
    expect(out).toContain('href="/receive"');
    expect(out).toMatch(/href="\/app\/history"[^>]*>View all</);
  });
});

describe('the Send first step', () => {
  it('asks for a @handle or a wallet address, with a labelled field', () => {
    const out = html(<RecipientStep onResolved={() => undefined} />);
    expect(out).toContain('Who are you sending to?');
    expect(out).toContain('@handle or wallet address');
    expect(out).toContain('placeholder="@name or 0x…"');
    expect(out).toContain('autoCapitalize="none"');
    expect(out).toContain('disabled'); // Continue stays off until something is typed
  });
});

describe('the Receive share text', () => {
  const base = { handle: 'chidi', address: ADDRESS, tokenSymbol: 'QUSDC' };
  it('with a request: "Pay @handle 25.00 QUSDC on Tidewire: <link>"', () => {
    expect(
      shareText({ ...base, request: { amount: '25.00', url: 'https://app.example.test/p/abc' } }),
    ).toBe('Pay @chidi 25.00 QUSDC on Tidewire: https://app.example.test/p/abc');
  });
  it('without one: the handle, the network and the address', () => {
    expect(shareText({ ...base, request: null })).toBe(
      `Pay @chidi on Tidewire. Send QUSDC on QIE Mainnet to ${ADDRESS}`,
    );
  });
  it('with no @handle it still reads naturally', () => {
    expect(shareText({ ...base, handle: null, request: null })).toBe(
      `Send QUSDC on QIE Mainnet to ${ADDRESS}`,
    );
    expect(
      shareText({ ...base, handle: null, request: { amount: '1.00', url: 'https://x.test/p/1' } }),
    ).toBe('Pay me 1.00 QUSDC on Tidewire: https://x.test/p/1');
  });
});
