import type { HistoryEntry, HistoryPage } from '@tidewire/core';
import { formatAmount } from '@tidewire/core/money';

/** One line of the Individual's history, as the page and /api/v1/history return it (amounts as base units + display). */
export interface HistoryEntryView {
  key: string;
  type: 'SENT' | 'RECEIVED' | 'REQUEST';
  /** ISO time, UTC. */
  at: string;
  counterparty: { name: string | null; email: string | null; address: string | null };
  detail: string | null;
  amount: { units: string; display: string };
  tokenSymbol: string;
  chainId: number;
  status: string;
  txHash: string | null;
  /** Why a Failed or Under review payment ended that way; the row says it in words. Null otherwise. */
  failureCode: string | null;
}

export interface HistoryPageView {
  data: HistoryEntryView[];
  nextCursor: string | null;
}

export function toHistoryEntryView(e: HistoryEntry): HistoryEntryView {
  return {
    key: e.key,
    type: e.type,
    at: e.at.toISOString(),
    counterparty: {
      name: e.counterpartyName,
      email: e.counterpartyEmail,
      address: e.counterpartyAddress,
    },
    detail: e.detail,
    amount: { units: e.amountUnits.toString(), display: formatAmount(e.amountUnits) },
    tokenSymbol: e.tokenSymbol,
    chainId: e.chainId,
    status: e.status,
    txHash: e.txHash,
    failureCode: e.failureCode,
  };
}

export const toHistoryPageView = (page: HistoryPage): HistoryPageView => ({
  data: page.data.map(toHistoryEntryView),
  nextCursor: page.nextCursor,
});
