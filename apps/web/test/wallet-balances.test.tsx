import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '@/components/ui/toast';
import type { BalanceView } from '@/lib/wallet/balances/view';

/**
 * The balance display on every screen. One shared component and hook draw the Individual home card, the Business overview, Send, Swap,
 * payouts and the wallet chip; these tests pin the states and prove the two account types show the SAME numbers for the same wallet.
 */

// The wallet hook is the only wagmi-dependent piece: it is replaced by a fixed answer so the screens render without a browser.
let mocked: BalanceView = { kind: 'disconnected' };
vi.mock('@/lib/wallet/balances/use-wallet-balances', () => ({
  useWalletBalances: () => ({
    view: mocked,
    address: 'address' in mocked ? mocked.address : null,
    connected: mocked.kind === 'ready' && mocked.source === 'connected',
    snapshot: null,
    tokenSymbol: 'QUSDC',
    refresh: () => undefined,
  }),
  refreshWalletBalances: () => undefined,
}));
vi.mock('@/components/wallet/wallet-link', () => ({
  WalletLinkCta: () => null,
  LinkThisWalletButton: () => null,
  useWalletLinkState: () => ({
    settling: false,
    connected: false,
    address: undefined,
    isLinked: false,
  }),
}));

const { WalletBalancesView, WalletBalances } = await import('@/components/wallet/wallet-balances');
const { HeroBalance } = await import('@/components/home/hero-balance');
const { BalancesCard } = await import('@/components/dashboard/dashboard-view');

const ADDRESS = '0xe2d6000000000000000000000000000000009C65';
const ready = (over: Partial<Extract<BalanceView, { kind: 'ready' }>> = {}): BalanceView => ({
  kind: 'ready',
  address: ADDRESS,
  source: 'connected',
  qie: { wei: 12_345_600_000_000_000_000n, display: '12.3456' },
  token: { symbol: 'QUSDC', units: 0n, display: '0.00' },
  total: { kind: 'usd', display: '1.97', note: null },
  refreshFailed: false,
  empty: false,
  ...over,
});
const text = (node: React.ReactElement) =>
  renderToStaticMarkup(<ToastProvider>{node}</ToastProvider>)
    .replace(/&#x27;/g, "'")
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
const draw = (view: BalanceView, variant: 'hero' | 'panel' | 'list' | 'menu' = 'panel') =>
  text(<WalletBalancesView view={view} variant={variant} onRefresh={() => undefined} />);

beforeEach(() => {
  mocked = { kind: 'disconnected' };
});

describe('every state, drawn once for everyone', () => {
  it('disconnected: the one place that says "Connect a wallet"', () => {
    const out = draw({ kind: 'disconnected' });
    expect(out).toContain('Connect a wallet');
    expect(out).toContain('see your balance');
  });

  it('the compact variants draw nothing when disconnected (their screens carry their own connect control)', () => {
    expect(draw({ kind: 'disconnected' }, 'list')).toBe('');
    expect(draw({ kind: 'disconnected' }, 'menu')).toBe('');
  });

  it('loading: a skeleton, no numbers and no prompt', () => {
    const html = renderToStaticMarkup(
      <WalletBalancesView
        view={{ kind: 'loading', address: ADDRESS }}
        variant="panel"
        onRefresh={() => undefined}
      />,
    );
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain('Loading your balance');
    expect(html).not.toContain('Connect a wallet');
  });

  it('RPC error: a friendly sentence and Try again, never an error message', () => {
    const out = draw({ kind: 'error', address: ADDRESS });
    expect(out).toContain("Couldn't load balance. Try again.");
    expect(out).toContain('Try again');
    expect(out).not.toMatch(/RPC|fetch|undefined|Error:/);
  });

  it('connected with zero: both assets 0.00, an empty-wallet line, the address, and NO connect prompt', () => {
    const out = draw(
      ready({
        qie: { wei: 0n, display: '0.00' },
        token: { symbol: 'QUSDC', units: 0n, display: '0.00' },
        total: { kind: 'usd', display: '0.00', note: null },
        empty: true,
      }),
    );
    expect(out).toContain('QIE 0.00');
    expect(out).toContain('QUSDC 0.00');
    expect(out).toContain('This wallet has no funds yet');
    expect(out).toContain('0xe2d6…9C65');
    expect(out).not.toContain('Connect a wallet');
  });

  it('QIE only: "QIE 12.3456" and "QUSDC 0.00", the total in dollars, no connect prompt', () => {
    const out = draw(ready());
    expect(out).toContain('USD 1.97');
    expect(out).toContain('QIE 12.3456');
    expect(out).toContain('QUSDC 0.00');
    expect(out).not.toContain('Connect');
  });

  it('QIE only with no price: the QIE amount is the main figure and "USD value unavailable" is shown, never 0.00', () => {
    const out = draw(
      ready({ total: { kind: 'qie', display: '12.3456', note: 'USD value unavailable' } }),
    );
    expect(out).toContain('12.3456 QIE');
    expect(out).toContain('USD value unavailable');
    expect(out).not.toContain('USD 0.00');
  });

  it('QUSDC only', () => {
    const out = draw(
      ready({
        qie: { wei: 0n, display: '0.00' },
        token: { symbol: 'QUSDC', units: 42_500_000n, display: '42.50' },
        total: { kind: 'usd', display: '42.50', note: null },
      }),
    );
    expect(out).toContain('USD 42.50');
    expect(out).toContain('QIE 0.00');
    expect(out).toContain('QUSDC 42.50');
  });

  it('both assets', () => {
    const out = draw(
      ready({
        qie: { wei: 10n * 10n ** 18n, display: '10.00' },
        token: { symbol: 'QUSDC', units: 2_500_000n, display: '2.50' },
        total: { kind: 'usd', display: '4.10', note: null },
      }),
    );
    expect(out).toContain('USD 4.10');
    expect(out).toContain('QIE 10.00');
    expect(out).toContain('QUSDC 2.50');
  });

  it('a failed refresh keeps the last numbers and offers Try again; there is always a refresh button', () => {
    const out = draw(ready({ refreshFailed: true }));
    expect(out).toContain('QIE 12.3456');
    expect(out).toContain("Couldn't refresh");
    expect(
      renderToStaticMarkup(
        <ToastProvider>
          <WalletBalancesView view={ready()} variant="panel" onRefresh={() => undefined} />
        </ToastProvider>,
      ),
    ).toContain('aria-label="Refresh balance"');
  });

  it("the account's own wallet shown while none is connected here says so (and is not a prompt)", () => {
    const out = draw(ready({ source: 'linked' }));
    expect(out).toContain('not connected in this browser');
    expect(out).toContain('QIE 12.3456');
  });

  it("the hero's eye hides every amount", () => {
    const out = text(
      <WalletBalancesView
        view={ready()}
        variant="hero"
        tone="dark"
        hidden
        onToggleHidden={() => undefined}
        onRefresh={() => undefined}
      />,
    );
    expect(out).not.toContain('12.3456');
    expect(out).toContain('••••••');
  });
});

describe('a wallet on the wrong network, and the address', () => {
  const wrong = (variant: 'hero' | 'panel' | 'list' | 'menu', view: BalanceView = ready()) =>
    text(
      <WalletBalancesView
        view={view}
        variant={variant}
        onRefresh={() => undefined}
        wrongNetwork
        onSwitch={() => undefined}
        networkName="QIE Mainnet"
      />,
    );

  it('says "Switch to QIE Mainnet" (never "Connect a wallet") on every card and list', () => {
    for (const variant of ['hero', 'panel', 'list'] as const) {
      const out = wrong(variant);
      expect(out, variant).toContain('Your wallet is on another network.');
      expect(out, variant).toContain('Switch to QIE Mainnet');
      expect(out, variant).not.toContain('Connect a wallet');
      expect(out, variant).toContain('not on QIE Mainnet'); // the address line no longer claims the right network
    }
  });

  it('also shows it when the balance could not be read, and the chip menu keeps its own button instead', () => {
    expect(wrong('panel', { kind: 'error', address: ADDRESS })).toContain('Switch to QIE Mainnet');
    expect(wrong('menu')).not.toContain('Switch to QIE Mainnet');
  });

  it('on the right network there is no switch button', () => {
    expect(draw(ready())).not.toContain('Switch to');
    expect(draw(ready())).toContain('QIE Mainnet');
  });

  it('shows the shortened address with a copy button on the cards, with the full address as its title', () => {
    const html = renderToStaticMarkup(
      <ToastProvider>
        <WalletBalancesView view={ready()} variant="hero" onRefresh={() => undefined} />
      </ToastProvider>,
    );
    expect(html).toContain('0xe2d6…9C65');
    expect(html).toContain(`title="${ADDRESS}"`);
    expect(html).toContain('aria-label="Copy wallet address"');
    expect(html).toContain('aria-label="Refresh balance"');
  });
});

describe('Individual and Business show the same thing for the same wallet', () => {
  const dashboard = (
    wallets: {
      id: string;
      label: string;
      address: string;
      verified: boolean;
      isReceiving: boolean;
    }[],
  ) => ({ balances: { wallets, totalQusdc: null } }) as never;
  const figures = (out: string) => ({
    qie: /QIE ([<\d.,]+)/.exec(out)?.[1],
    qusdc: /QUSDC ([<\d.,]+)/.exec(out)?.[1],
    usd: /USD ([\d.,]+)/.exec(out)?.[1],
  });

  const cases: [string, BalanceView][] = [
    ['QIE only', ready()],
    [
      'both',
      ready({
        qie: { wei: 10n * 10n ** 18n, display: '10.00' },
        token: { symbol: 'QUSDC', units: 2_500_000n, display: '2.50' },
        total: { kind: 'usd', display: '4.10', note: null },
      }),
    ],
    [
      'QUSDC only',
      ready({
        qie: { wei: 0n, display: '0.00' },
        token: { symbol: 'QUSDC', units: 42_500_000n, display: '42.50' },
        total: { kind: 'usd', display: '42.50', note: null },
      }),
    ],
    [
      'no price',
      ready({ total: { kind: 'qie', display: '12.3456', note: 'USD value unavailable' } }),
    ],
  ];
  for (const [name, view] of cases) {
    it(`${name}: the Individual home card and the Business overview show identical balances and the same fallback`, () => {
      mocked = view;
      const individual = text(
        <HeroBalance
          view={{ primary: null, walletCount: 0, qusdc: null, qie: null, tokenSymbol: 'QUSDC' }}
        />,
      );
      const business = text(<BalancesCard view={dashboard([])} />);
      expect(figures(individual)).toEqual(figures(business));
      expect(figures(individual).qie).toBe(view.kind === 'ready' ? view.qie.display : undefined);
      expect(individual.includes('USD value unavailable')).toBe(
        business.includes('USD value unavailable'),
      );
      for (const out of [individual, business]) {
        expect(out).not.toContain('Connect a wallet');
        expect(out).not.toContain('Connect QIE Wallet');
      }
    });
  }

  it('the same wallet state everywhere: with a wallet connected neither shell shows the prompt, with none both show it', () => {
    mocked = ready();
    const hero = text(
      <HeroBalance
        view={{ primary: null, walletCount: 0, qusdc: null, qie: null, tokenSymbol: 'QUSDC' }}
      />,
    );
    const card = text(<BalancesCard view={dashboard([])} />);
    expect(hero).not.toContain('Connect a wallet');
    expect(card).not.toContain('Connect a wallet');
    mocked = { kind: 'disconnected' };
    expect(
      text(
        <HeroBalance
          view={{ primary: null, walletCount: 0, qusdc: null, qie: null, tokenSymbol: 'QUSDC' }}
        />,
      ),
    ).toContain('Connect a wallet');
    expect(text(<BalancesCard view={dashboard([])} />)).toContain('Connect a wallet');
  });

  it("the Business card lists the organization's wallets without balances of their own (one source of numbers)", () => {
    mocked = ready();
    const out = text(
      <BalancesCard
        view={dashboard([
          { id: 'w1', label: 'Treasury', address: ADDRESS, verified: true, isReceiving: true },
        ])}
      />,
    );
    expect(out).toContain('Treasury');
    expect(out).toContain('Receives payments');
    expect(out.match(/QIE 12\.3456/g)).toHaveLength(1);
  });

  it("the wired component renders the hook's view (Send, Swap, payouts and the chip use it the same way)", () => {
    mocked = ready();
    expect(text(<WalletBalances variant="list" />)).toContain('QIE 12.3456');
    expect(text(<WalletBalances variant="menu" />)).toContain('QUSDC 0.00');
  });
});

describe('no screen can show a stale "Connect a wallet" for a connected wallet', () => {
  const web = path.resolve(import.meta.dirname, '..');
  const walk = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const full = path.join(dir, name);
      if (['node_modules', '.next', 'test'].includes(name)) return [];
      return statSync(full).isDirectory() ? walk(full) : /\.tsx$/.test(name) ? [full] : [];
    });
  const sources = ['app', 'components'].flatMap((d) => walk(path.join(web, d)));
  const rel = (f: string) => path.relative(web, f).split(path.sep).join('/');

  it('the words "Connect a wallet" exist only in components that check the connection first', () => {
    const allowed = new Set([
      'components/wallet/wallet-balances.tsx', // disconnected view
      'components/wallet/wallet-link.tsx', // WalletLinkCta / WalletRequired: not connected only
      'components/receive/receive-unlinked.tsx', // not connected only
      'components/home/add-cash.tsx', // not connected only
      'components/app/wallet-chip.tsx', // the chip's own not-connected menu
      'components/checkout/checkout-preview.tsx', // the PUBLIC pay page: a payer, not an account holder
    ]);
    const offenders = sources
      .filter((f) =>
        /Connect a wallet/.test(
          readFileSync(f, 'utf8')
            .replace(/\/\*[\s\S]*?\*\//g, '')
            .replace(/(^|[^:])\/\/.*$/gm, '$1'),
        ),
      )
      .map(rel)
      .filter((f) => !allowed.has(f));
    expect(offenders).toEqual([]);
  });

  it("balances come from ONE hook: nothing but the shared hook reads a wallet's balance for the wallet screens", () => {
    const readers = sources
      .filter((f) =>
        /usePayerBalances|getBalance\(|functionName: 'balanceOf'/.test(readFileSync(f, 'utf8')),
      )
      .map(rel)
      .sort();
    // The public checkout only ASKS for the payer's numbers through usePayerBalances, which is an adapter over the shared hook
    // (components/checkout/use-balances.ts); nothing reads a balance from the chain on its own.
    expect(readers).toEqual(['components/checkout/checkout-pay.tsx']);
    const adapter = readFileSync(path.join(web, 'components/checkout/use-balances.ts'), 'utf8');
    expect(adapter).toContain('useWalletBalances');
    expect(adapter).not.toMatch(/getBalance\(|functionName: 'balanceOf'|readContract/);
  });
});
