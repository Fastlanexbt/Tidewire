import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { LinkRow, RowList } from '@/components/app/list-rows';
import { SubPageHeader } from '@/components/app/sub-page-header';
import { ActionTiles } from '@/components/home/action-tiles';
import { AddCash } from '@/components/home/add-cash';
import { HeroBalance } from '@/components/home/hero-balance';
import { RecentActivity } from '@/components/home/recent-activity';
import { shareText } from '@/components/receive/share-text';
import { isSendMode, MODE_TEXT } from '@/components/send/send-modes';
import { ToastProvider } from '@/components/ui/toast';
import SendHubPage from '@/app/(wallet)/send/page';
import ReceiveHubPage from '@/app/(wallet)/receive/page';
import type { HistoryEntryView, WalletHomeView } from '@/lib/api';

/** The Individual home, its sub-page pattern, Add cash and the Send/Receive text, rendered as the person sees them. */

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

describe('the hero balance card', () => {
  it('shows "Total balance", a "USD" figure, an eye button and the Assets pill', () => {
    const out = html(<HeroBalance view={wallet()} />);
    expect(out).toContain('Total balance');
    expect(out).toMatch(/USD<\/span><span[^>]*>12\.50</);
    expect(out).toContain('aria-label="Hide balance"');
    expect(out).toMatch(/aria-haspopup="dialog"[^>]*>Assets/);
  });

  it('the Assets sheet lists QUSDC and QIE with their balances', () => {
    const out = html(<HeroBalance view={wallet()} />);
    expect(out).toContain('Assets');
    expect(out).toContain('What your wallets hold on QIE Mainnet.');
    expect(out).toContain('>QUSDC<');
    expect(out).toContain('12.50');
    expect(out).toContain('>QIE<');
    expect(out).toContain('3.2100');
    expect(out).toContain('QIE pays the network fee of each transaction.');
  });

  it('a balance that could not be read is "Unavailable", never zero', () => {
    const out = html(<HeroBalance view={wallet({ qusdc: null, qie: null })} />);
    expect(out.match(/Unavailable/g)?.length).toBeGreaterThanOrEqual(3); // the figure and both sheet rows
    expect(out).not.toContain('0.00');
  });

  it('says how many wallets the balances add up across', () => {
    expect(html(<HeroBalance view={wallet({ walletCount: 2 })} />)).toContain(
      'across your 2 wallets',
    );
    expect(html(<HeroBalance view={wallet()} />)).not.toContain('across your');
  });

  it('with no wallet it shows USD 0.00, says why and offers a clear "Connect a wallet" button (and no Assets pill)', () => {
    const out = html(
      <HeroBalance view={wallet({ primary: null, walletCount: 0, qusdc: null, qie: null })} />,
    );
    expect(out).toMatch(/USD<\/span><span[^>]*>0\.00</);
    expect(out).toContain('Connect QIE Wallet or MetaMask to see your balance');
    expect(out).toMatch(/href="\/onboarding"[^>]*>Connect a wallet</);
    expect(out).not.toMatch(/aria-haspopup="dialog"[^>]*>Assets/);
    expect(out).not.toContain('Unavailable');
  });
});

describe('the action tiles', () => {
  it('are Send, Receive, Swap and Add cash, each with its label under a rounded square', () => {
    const out = html(<ActionTiles address={ADDRESS} tokenSymbol="QUSDC" />);
    for (const [label, href] of [
      ['Send', '/send'],
      ['Receive', '/receive'],
      ['Swap', '/swap'],
    ] as const) {
      expect(out, label).toMatch(new RegExp(`href="${href}"[^>]*>.*?<span[^>]*>${label}</span>`));
    }
    expect(out).toContain('>Add cash<');
    expect(out).toContain('rounded-[22px]');
    expect(out).toContain('grid-cols-4');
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
  it('lists the items it is given as plain rows and links to all of History', () => {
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
    expect(out).not.toContain('rounded-card'); // no box around the list
  });

  it('has an empty state with the two next steps', () => {
    const out = html(<RecentActivity entries={[]} />);
    expect(out).toContain('No activity yet');
    expect(out).toContain('href="/send"');
    expect(out).toContain('href="/receive"');
    expect(out).toMatch(/href="\/app\/history"[^>]*>View all</);
  });
});

describe('the sub-page pattern', () => {
  it('has a round back button on the left and a centered title', () => {
    const out = html(<SubPageHeader title="Receive" />);
    expect(out).toContain('aria-label="Back"');
    expect(out).toContain('href="/home"');
    expect(out).toContain('rounded-full');
    expect(out).toContain('size-11'); // a 44px target
    expect(out).toMatch(/<h1[^>]*text-center[^>]*>Receive</);
    expect(html(<SubPageHeader title="Deposit" backHref="/receive" />)).toContain(
      'href="/receive"',
    );
  });

  it('a list row is an icon circle, a title, a subtitle and a chevron, at least 44px tall', () => {
    const out = html(
      <RowList>
        <LinkRow
          href="/x"
          icon="M0 0"
          title="Wallet address"
          subtitle="Send QUSDC to any QIE address"
        />
      </RowList>,
    );
    expect(out).toContain('rounded-full'); // the icon circle
    expect(out).toContain('Wallet address');
    expect(out).toContain('Send QUSDC to any QIE address');
    expect(out).toContain('M9 5l7 7-7 7'); // the chevron
    expect(out).toContain('min-h-16');
    expect(out).not.toContain('rounded-card'); // no card box
  });
});

describe('the Send hub', () => {
  it('has two rows, each opening the existing send flow', () => {
    const out = html(<SendHubPage />);
    expect(out).toMatch(/<h1[^>]*>Send</);
    expect(out).toContain('Tidewire handle');
    expect(out).toContain('Send to a Tidewire user');
    expect(out).toContain('href="/send/handle"');
    expect(out).toContain('Wallet address');
    expect(out).toContain('Send QUSDC to any QIE address');
    expect(out).toContain('href="/send/address"');
  });

  it('knows only the two send modes', () => {
    expect(isSendMode('handle')).toBe(true);
    expect(isSendMode('address')).toBe(true);
    for (const bad of ['', 'Handle', 'qr', '../x', 'handle/'])
      expect(isSendMode(bad), bad).toBe(false);
    expect(MODE_TEXT.handle.placeholder).toBe('@name');
    expect(MODE_TEXT.address.placeholder).toBe('0x…');
  });
});

describe('the Receive hub', () => {
  it('has Deposit and Request QUSDC', () => {
    const out = html(<ReceiveHubPage />);
    expect(out).toMatch(/<h1[^>]*>Receive</);
    expect(out).toContain('Deposit');
    expect(out).toContain('Receive QUSDC or QIE');
    expect(out).toContain('href="/receive/deposit"');
    expect(out).toContain('Request QUSDC');
    expect(out).toContain('Share a payment link');
    expect(out).toContain('href="/receive/request"');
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
