import { findDeployment } from '@tidewire/chain';
import { listWallets } from '@tidewire/core';
import type { Ctx } from '@tidewire/core';
import { formatAmount } from '@tidewire/core/money';
import { readBalances } from '../chain/balances';
import { formatNative } from './dashboard';
import type { MoneyView } from './views';

/**
 * What the Individual home shows about the person's wallets: the primary wallet and the balances, read from the chain the
 * same way the Business dashboard reads its wallet balances (verified wallets only, a 15 s cache, `null` when the chain
 * cannot be read, which the page words as "unavailable" and never shows as zero).
 */
export interface WalletHomeView {
  /** The receiving wallet, else the oldest verified one; null until a wallet is connected and verified. */
  primary: { address: string; label: string; chainId: number } | null;
  walletCount: number;
  /** Across all verified wallets. */
  qusdc: MoneyView | null;
  /** QIE, already formatted to 4 decimals. */
  qie: string | null;
  /** The settlement token's symbol on this network (QUSDC; mQUSDC on the local test chain). */
  tokenSymbol: string;
}

const money = (units: bigint): MoneyView => ({
  units: units.toString(),
  display: formatAmount(units),
});

export async function loadWalletHome(ctx: Ctx): Promise<WalletHomeView> {
  const wallets = (await listWallets(ctx))
    .filter((w) => w.verifiedAt !== null)
    .sort(
      (a, b) =>
        Number(b.isReceiving) - Number(a.isReceiving) ||
        a.createdAt.getTime() - b.createdAt.getTime(),
    );
  const primary = wallets[0] ?? null;
  const reads = await Promise.all(wallets.map((w) => readBalances(w.chainId, w.address)));
  const readable = reads.filter((r) => r !== null);
  const all = wallets.length > 0 && readable.length === wallets.length;
  return {
    primary: primary
      ? { address: primary.address, label: primary.label, chainId: primary.chainId }
      : null,
    walletCount: wallets.length,
    qusdc: all ? money(readable.reduce((sum, r) => sum + BigInt(r.qusdcUnits), 0n)) : null,
    qie: all ? formatNative(readable.reduce((sum, r) => sum + BigInt(r.nativeWei), 0n)) : null,
    tokenSymbol: (primary && findDeployment(primary.chainId)?.token.symbol) || 'QUSDC',
  };
}
