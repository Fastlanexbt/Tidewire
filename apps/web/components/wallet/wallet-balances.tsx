'use client';

import { ButtonLink } from '@/components/ui/button-link';
import { CopyButton } from '@/components/ui/copy-button';
import { shortAddress } from '@/lib/format';
import { useHideBalance } from '@/lib/wallet/balances/hide-preference';
import { useWalletBalances } from '@/lib/wallet/balances/use-wallet-balances';
import type { BalanceView } from '@/lib/wallet/balances/view';

/**
 * THE balance display, the same for every screen of both account types: the Individual home card, Send, Swap, the Business overview,
 * the wallet chip's menu. It draws a `BalanceView` (lib/wallet/balances/view.ts), so the states are the same everywhere. A wallet on
 * another network than QIE Mainnet gets "Switch to QIE Mainnet" under the balances (never "Connect a wallet"); the address has a copy
 * button.
 *   disconnected  "Connect a wallet" (the ONE place that prompt exists, and only when no wallet is connected or linked)
 *   loading       a skeleton
 *   error         "Couldn't load balance. Try again."
 *   ready         the total (dollars, or the QIE amount with "USD value unavailable"), then the two assets, then the address
 *
 * Variants: `hero` (the big card figure with a hide/show eye), `panel` (a card on the Business overview), `list` (just the asset rows,
 * for Send and Swap) and `menu` (compact, inside the wallet chip). `WalletBalancesView` is the pure drawing; `WalletBalances` wires it.
 */

export type BalancesVariant = 'hero' | 'panel' | 'list' | 'menu';
export type BalancesTone = 'light' | 'dark';

const TONE = {
  light: {
    main: 'text-text',
    muted: 'text-text-muted',
    rule: 'divide-border border-border',
    skeleton: 'bg-surface-2',
  },
  dark: {
    main: 'text-text-inverse',
    muted: 'text-text-inverse/70',
    rule: 'divide-white/15 border-white/15',
    skeleton: 'bg-white/15',
  },
} as const;

function RefreshButton({ onRefresh, tone }: { onRefresh: () => void; tone: BalancesTone }) {
  return (
    <button
      type="button"
      onClick={onRefresh}
      aria-label="Refresh balance"
      className={`inline-flex size-11 shrink-0 items-center justify-center rounded-full ${
        tone === 'dark'
          ? 'text-text-inverse/80 hover:bg-white/10'
          : 'text-text-muted hover:bg-surface-2'
      }`}
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        className="size-5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M20 12a8 8 0 1 1-2.3-5.6M20 4v5h-5" />
      </svg>
    </button>
  );
}

function EyeButton({
  hidden,
  onToggle,
  tone,
}: {
  hidden: boolean;
  onToggle: () => void;
  tone: BalancesTone;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={hidden}
      aria-label={hidden ? 'Show balance' : 'Hide balance'}
      className={`flex size-11 shrink-0 items-center justify-center rounded-full ${
        tone === 'dark'
          ? 'text-text-inverse/80 hover:bg-white/10'
          : 'text-text-muted hover:bg-surface-2'
      }`}
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        className="size-5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {hidden ? (
          <path d="M3 3l18 18M10.6 6.1A9.7 9.7 0 0 1 12 6c5 0 8.5 4 9.5 6-.4.8-1.1 1.8-2 2.8M6.5 7.5C4.4 8.9 3 10.9 2.5 12c1 2 4.5 6 9.5 6 1.5 0 2.8-.4 4-1M9.9 9.9a3 3 0 0 0 4.2 4.2" />
        ) : (
          <path d="M2.5 12C3.5 10 7 6 12 6s8.5 4 9.5 6c-1 2-4.5 6-9.5 6s-8.5-4-9.5-6zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z" />
        )}
      </svg>
    </button>
  );
}

function Skeleton({ variant, tone }: { variant: BalancesVariant; tone: BalancesTone }) {
  const bar = `motion-safe:animate-pulse rounded-full ${TONE[tone].skeleton}`;
  return (
    <div aria-busy="true" role="status" className="space-y-3">
      <span className="sr-only">Loading your balance…</span>
      {variant === 'hero' || variant === 'panel' ? <div className={`${bar} h-10 w-44`} /> : null}
      <div className={`${bar} h-5 w-full`} />
      <div className={`${bar} h-5 w-4/5`} />
    </div>
  );
}

const MASK = '••••••';

/** A wallet is connected but on another network: say so and offer the one action, never "Connect a wallet". */
function SwitchNetwork({
  networkName,
  switching,
  onSwitch,
  tone,
}: {
  networkName: string;
  switching: boolean;
  onSwitch: () => void;
  tone: BalancesTone;
}) {
  const t = TONE[tone];
  return (
    <div role="status" className="space-y-2">
      <p className={`text-caption ${t.muted}`}>Your wallet is on another network.</p>
      <button
        type="button"
        onClick={onSwitch}
        disabled={switching}
        aria-busy={switching}
        className={`inline-flex min-h-11 items-center rounded-full px-5 text-body font-semibold disabled:opacity-60 ${
          tone === 'dark'
            ? 'bg-white text-text hover:bg-white/90'
            : 'bg-brand-600 text-text-inverse hover:bg-brand-700'
        }`}
      >
        {switching ? 'Switching…' : `Switch to ${networkName}`}
      </button>
    </div>
  );
}

export function WalletBalancesView({
  view,
  variant,
  tone = 'light',
  hidden = false,
  onToggleHidden,
  onRefresh,
  connectHref = '/onboarding',
  wrongNetwork = false,
  switching = false,
  onSwitch,
  networkName = 'QIE Mainnet',
}: {
  view: BalanceView;
  variant: BalancesVariant;
  tone?: BalancesTone;
  /** The big figure and the asset amounts are hidden (the hero's eye). */
  hidden?: boolean;
  /** Present on the hero: shows the eye. */
  onToggleHidden?: () => void;
  onRefresh: () => void;
  connectHref?: string;
  /** The connected wallet is on another network than the app's: "Switch to QIE Mainnet" is shown (the chip has its own). */
  wrongNetwork?: boolean;
  switching?: boolean;
  onSwitch?: () => void;
  networkName?: string;
}) {
  const t = TONE[tone];
  const compact = variant === 'list' || variant === 'menu';
  const switchBlock =
    wrongNetwork && onSwitch && variant !== 'menu' ? (
      <SwitchNetwork
        networkName={networkName}
        switching={switching}
        onSwitch={onSwitch}
        tone={tone}
      />
    ) : null;

  if (view.kind === 'disconnected') {
    // The list and the menu live on screens that have their own connect controls; only the cards carry the prompt.
    if (compact) return null;
    return (
      <div className="space-y-3">
        <p className={`text-body ${t.muted}`}>
          Connect QIE Wallet or MetaMask to see your balance and to send and receive.
        </p>
        <ButtonLink
          href={connectHref}
          variant={tone === 'dark' ? 'white' : 'primary'}
          size="lg"
          className="w-full sm:w-auto"
        >
          Connect a wallet
        </ButtonLink>
      </div>
    );
  }
  if (view.kind === 'loading') return <Skeleton variant={variant} tone={tone} />;
  if (view.kind === 'error') {
    return (
      <div role="alert" className="space-y-2">
        <p className={`text-body ${t.main}`}>Couldn&apos;t load balance. Try again.</p>
        <button
          type="button"
          onClick={onRefresh}
          className={`inline-flex min-h-11 items-center rounded-full border px-5 text-body font-medium ${
            tone === 'dark'
              ? 'border-white/40 text-text-inverse hover:bg-white/10'
              : 'border-border-strong text-text hover:bg-surface-2'
          }`}
        >
          Try again
        </button>
        {switchBlock}
      </div>
    );
  }

  const figure = hidden ? MASK : view.total.display;
  const rows = [
    { label: 'QIE', value: hidden ? MASK : view.qie.display },
    { label: view.token.symbol, value: hidden ? MASK : view.token.display },
  ];
  return (
    <div aria-live="polite" className="space-y-3">
      {variant === 'hero' || variant === 'panel' ? (
        <div>
          <p className={`t-amount ${t.main}`}>
            {view.total.kind === 'usd' ? (
              <>
                <span className={`mr-2 text-body-lg font-medium ${t.muted}`}>USD</span>
                <span className="text-[40px] font-semibold leading-[48px]">{figure}</span>
              </>
            ) : (
              <>
                <span className="text-[40px] font-semibold leading-[48px]">{figure}</span>
                <span className={`ml-2 text-body-lg font-medium ${t.muted}`}>QIE</span>
              </>
            )}
          </p>
          {view.total.note ? (
            <p className={`mt-1 text-caption ${t.muted}`}>{view.total.note}</p>
          ) : null}
        </div>
      ) : null}

      <ul
        aria-label="Balances by asset"
        className={`divide-y ${variant === 'menu' ? '' : `border-y ${t.rule}`} ${t.rule}`}
      >
        {rows.map((row) => (
          <li
            key={row.label}
            className="flex min-h-11 items-center justify-between gap-4 py-2 text-body"
          >
            <span className={t.muted}>{row.label}</span>
            <span className={`t-amount font-medium ${t.main}`}>{row.value}</span>
          </li>
        ))}
      </ul>

      {view.empty ? (
        <p className={`text-caption ${t.muted}`}>
          This wallet has no funds yet. Add cash or swap to get started.
        </p>
      ) : null}
      {view.refreshFailed ? (
        <p role="alert" className={`text-caption ${t.muted}`}>
          Couldn&apos;t refresh. Showing the last balance.{' '}
          <button
            type="button"
            onClick={onRefresh}
            className="min-h-11 font-medium underline underline-offset-4"
          >
            Try again
          </button>
        </p>
      ) : null}

      {switchBlock}

      {variant !== 'menu' ? (
        <div className="flex items-center justify-between gap-2">
          <div className={`flex min-w-0 items-center gap-1 text-caption ${t.muted}`}>
            <span className="font-mono" title={view.address}>
              {shortAddress(view.address)}
            </span>
            <CopyButton value={view.address} label="wallet address" />
            <span className="min-w-0 truncate">
              {view.source === 'linked'
                ? ' · not connected in this browser'
                : wrongNetwork
                  ? ` · not on ${networkName}`
                  : ` · ${networkName}`}
            </span>
          </div>
          <div className="flex shrink-0 items-center">
            {onToggleHidden ? (
              <EyeButton hidden={hidden} onToggle={onToggleHidden} tone={tone} />
            ) : null}
            <RefreshButton onRefresh={onRefresh} tone={tone} />
          </div>
        </div>
      ) : null}
    </div>
  );
}

/** The wired balance display. `fallbackAddress` is the account's own wallet, shown when no wallet is connected in this browser. */
export function WalletBalances({
  variant,
  tone = 'light',
  fallbackAddress = null,
  hideable = false,
  connectHref,
}: {
  variant: BalancesVariant;
  tone?: BalancesTone;
  fallbackAddress?: string | null;
  hideable?: boolean;
  connectHref?: string;
}) {
  const { view, refresh, wrongNetwork, networkName, switching, switchNetwork } = useWalletBalances({
    fallbackAddress,
  });
  const { hidden, toggle } = useHideBalance();
  return (
    <WalletBalancesView
      view={view}
      variant={variant}
      tone={tone}
      hidden={hideable && hidden}
      onToggleHidden={hideable ? toggle : undefined}
      onRefresh={refresh}
      connectHref={connectHref}
      wrongNetwork={wrongNetwork}
      switching={switching}
      onSwitch={() => void switchNetwork()}
      networkName={networkName}
    />
  );
}
