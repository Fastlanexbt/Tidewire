import { formatAmount } from '@tidewire/core/money';
import type { PaymentDetail, PaymentRow, PayoutTxParams } from '@tidewire/core';
import { decimalToBigInt } from '@tidewire/db';
import type { PaymentEvent, Recipient, Wallet } from '@tidewire/db';
import type { WalletBalances } from '../chain/balances';

/** API shapes. Money is always a string; nothing here exposes a signature or an internal id. */

export interface WalletView {
  id: string;
  address: string;
  label: string;
  chainId: number;
  kind: Wallet['kind'];
  provider: string | null;
  isReceiving: boolean;
  isDefaultPaying: boolean;
  verified: boolean;
  verifiedAt: Date | null;
  createdAt: Date;
  /** Null when the chain could not be read (shown as "unavailable", never as zero). */
  balances: WalletBalances | null;
}

export function toWalletView(wallet: Wallet, balances: WalletBalances | null = null): WalletView {
  return {
    id: wallet.id,
    address: wallet.address,
    label: wallet.label,
    chainId: wallet.chainId,
    kind: wallet.kind,
    provider: wallet.provider,
    isReceiving: wallet.isReceiving,
    isDefaultPaying: wallet.isDefaultPaying,
    verified: wallet.verifiedAt !== null,
    verifiedAt: wallet.verifiedAt,
    createdAt: wallet.createdAt,
    balances,
  };
}

export interface RecipientView {
  id: string;
  type: Recipient['type'];
  name: string;
  email: string | null;
  country: string | null;
  walletAddress: string;
  notes: string | null;
  archived: boolean;
  createdAt: Date;
}

export function toRecipientView(r: Recipient): RecipientView {
  return {
    id: r.id,
    type: r.type,
    name: r.name,
    email: r.email,
    country: r.country,
    walletAddress: r.walletAddress,
    notes: r.notes,
    archived: r.archivedAt !== null,
    createdAt: r.createdAt,
  };
}

/** A money amount as the API returns it: base units as a string, and the display string. */
export interface MoneyView {
  units: string;
  display: string;
}

const money = (units: bigint): MoneyView => ({
  units: units.toString(),
  display: formatAmount(units),
});

export interface PaymentView {
  id: string;
  direction: 'IN' | 'OUT';
  kind: string;
  status: string;
  recipient: { id: string; name: string } | null;
  /** The other party in words: the recipient, the customer (with the invoice number) or the payment link's title. */
  counterparty: string | null;
  description: string | null;
  amount: MoneyView;
  fee: MoneyView;
  /** IN: what the merchant receives. OUT: what the sender pays (amount + fee). */
  net: MoneyView;
  feeBps: number;
  tokenSymbol: string;
  chainId: number;
  beneficiaryAddress: string;
  txHash: string | null;
  failureCode: string | null;
  failureMessage: string | null;
  createdAt: Date;
  submittedAt: Date | null;
  settledAt: Date | null;
  completedAt: Date | null;
}

export function counterpartyOf(p: PaymentRow): string | null {
  if (p.recipient) return p.recipient.name;
  if (p.invoice) return `${p.invoice.customer.name} (${p.invoice.number})`;
  if (p.paymentLink) return p.paymentLink.title;
  return null;
}

export function toPaymentView(p: PaymentRow): PaymentView {
  return {
    id: p.id,
    direction: p.direction,
    kind: p.kind,
    status: p.status,
    recipient: p.recipient,
    counterparty: counterpartyOf(p),
    description: p.description,
    amount: money(decimalToBigInt(p.amountUnits)),
    fee: money(decimalToBigInt(p.feeUnits)),
    net: money(decimalToBigInt(p.netUnits)),
    feeBps: p.feeBpsQuoted,
    tokenSymbol: p.tokenSymbol,
    chainId: p.chainId,
    beneficiaryAddress: p.beneficiaryAddress,
    txHash: p.txHash,
    failureCode: p.failureCode,
    failureMessage: p.failureMessage,
    createdAt: p.createdAt,
    submittedAt: p.submittedAt,
    settledAt: p.settledAt,
    completedAt: p.completedAt,
  };
}

export interface PaymentEventView {
  id: string;
  fromStatus: string | null;
  toStatus: string;
  reason: string | null;
  createdAt: Date;
}

export interface PaymentDetailView extends PaymentView {
  events: PaymentEventView[];
  /** When each step of the timeline happened, where the events say so. */
  times: { created?: Date; approved?: Date; submitted?: Date; confirmed?: Date; completed?: Date };
}

const eventView = (e: PaymentEvent): PaymentEventView => ({
  id: e.id,
  fromStatus: e.fromStatus,
  toStatus: e.toStatus,
  reason: e.reason,
  createdAt: e.createdAt,
});

export function toPaymentDetailView(p: PaymentDetail): PaymentDetailView {
  const firstTo = (status: string) => p.events.find((e) => e.toStatus === status)?.createdAt;
  return {
    ...toPaymentView(p),
    events: p.events.map(eventView),
    times: {
      created: p.events[0]?.createdAt ?? p.createdAt,
      approved: firstTo('AWAITING_FUNDING'),
      submitted: p.submittedAt ?? undefined,
      confirmed: p.settledAt ?? firstTo('SETTLED_ON_CHAIN'),
      completed: p.completedAt ?? undefined,
    },
  };
}

/** The values the browser needs to build the on-chain call. Bigints leave as strings. */
export interface TxParamsView {
  ref: string;
  chainId: number;
  router: string;
  token: string;
  recipient: string;
  amountUnits: string;
  feeUnits: string;
  senderPaysUnits: string;
}

export function toTxParamsView(t: PayoutTxParams): TxParamsView {
  return {
    ref: t.ref,
    chainId: t.chainId,
    router: t.router,
    token: t.token,
    recipient: t.recipient,
    amountUnits: t.amountUnits.toString(),
    feeUnits: t.feeUnits.toString(),
    senderPaysUnits: t.senderPaysUnits.toString(),
  };
}
