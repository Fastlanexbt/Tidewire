import { dashboardSummary, listPayments, listWallets } from '@tidewire/core';
import type { Ctx, DashboardRange } from '@tidewire/core';
import { formatAmount } from '@tidewire/core/money';
import { readBalances } from '../chain/balances';
import type { PaymentView } from './views';
import { toPaymentView } from './views';
import type { MoneyView } from './views';

/** The Overview (API_SPECIFICATION §9 `/dashboard/summary`): numbers, wallet balances read from the chain, recent activity. */

const money = (units: bigint): MoneyView => ({
  units: units.toString(),
  display: formatAmount(units),
});

/** QIE in 18-decimal wei, shown to 4 decimals (rounded down): "12.3456". */
export const formatNative = (wei: bigint): string =>
  formatAmount(wei / 10n ** 14n, 4, { minFraction: 2 });

export interface WalletBalanceView {
  id: string;
  label: string;
  address: string;
  verified: boolean;
  isReceiving: boolean;
  /** Null when the chain could not be read: shown as "unavailable", never as zero. */
  qusdc: MoneyView | null;
  qie: string | null;
}

export interface DashboardView {
  range: DashboardRange;
  from: Date;
  to: Date;
  collected: MoneyView;
  paidOut: MoneyView;
  fees: MoneyView;
  counts: { pending: number; completed: number; failed: number };
  outstanding: {
    total: MoneyView;
    count: number;
    invoices: {
      id: string;
      number: string;
      customerName: string;
      dueDate: Date;
      outstanding: MoneyView;
      overdue: boolean;
    }[];
  };
  series: { date: string; inUnits: string; outUnits: string }[];
  isNew: boolean;
  checklist: { wallet: boolean; recipient: boolean; invoice: boolean };
  balances: { wallets: WalletBalanceView[]; totalQusdc: MoneyView | null };
  recent: PaymentView[];
}

export async function loadDashboard(ctx: Ctx, range: DashboardRange): Promise<DashboardView> {
  const [summary, wallets, recent] = await Promise.all([
    dashboardSummary(ctx, range),
    listWallets(ctx),
    listPayments(ctx, { limit: 8 }),
  ]);
  const walletViews: WalletBalanceView[] = await Promise.all(
    wallets.map(async (w) => {
      // Only a verified wallet is the organization's; the read is cached for 15 s and null on an RPC outage.
      const balances = w.verifiedAt ? await readBalances(w.chainId, w.address) : null;
      return {
        id: w.id,
        label: w.label,
        address: w.address,
        verified: w.verifiedAt !== null,
        isReceiving: w.isReceiving,
        qusdc: balances ? money(BigInt(balances.qusdcUnits)) : null,
        qie: balances ? formatNative(BigInt(balances.nativeWei)) : null,
      };
    }),
  );
  const readable = walletViews.filter((w) => w.verified);
  const totalQusdc =
    readable.length > 0 && readable.every((w) => w.qusdc !== null)
      ? money(readable.reduce((sum, w) => sum + BigInt((w.qusdc as MoneyView).units), 0n))
      : null;

  return {
    range: summary.range,
    from: summary.from,
    to: summary.to,
    collected: money(summary.collectedUnits),
    paidOut: money(summary.paidOutUnits),
    fees: money(summary.feesUnits),
    counts: summary.counts,
    outstanding: {
      total: money(summary.outstanding.totalUnits),
      count: summary.outstanding.count,
      invoices: summary.outstanding.invoices.map((i) => ({
        id: i.id,
        number: i.number,
        customerName: i.customerName,
        dueDate: i.dueDate,
        outstanding: money(i.outstandingUnits),
        overdue: i.overdue,
      })),
    },
    series: summary.series.map((p) => ({
      date: p.date,
      inUnits: p.inUnits.toString(),
      outUnits: p.outUnits.toString(),
    })),
    isNew: summary.isNew,
    checklist: summary.checklist,
    balances: { wallets: walletViews, totalQusdc },
    recent: recent.data.map(toPaymentView),
  };
}
