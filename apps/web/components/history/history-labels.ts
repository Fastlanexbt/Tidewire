import type { HistoryFilter } from '@tidewire/core';
import type { BadgeIcon, BadgeTone } from '@/components/ui/badge';
import { shortAddress } from '@/lib/format';
import type { HistoryEntryView } from '@/lib/api';

/** Pure labels for the history page: tabs, empty states, who the other side is, how a request's status looks. */

/** 20 per page; "Load more" asks for the next 20. */
export const HISTORY_PAGE_SIZE = 20;

export const HISTORY_TABS: readonly { id: HistoryFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'sent', label: 'Sent' },
  { id: 'received', label: 'Received' },
  { id: 'requests', label: 'Requests' },
];

export const EMPTY_TEXT: Record<HistoryFilter, { title: string; description: string }> = {
  all: {
    title: 'No activity yet',
    description:
      'Payments you send, payments you receive and requests you create will be listed here.',
  },
  sent: {
    title: 'No sent payments yet',
    description: 'Payments you send from your wallet will be listed here, with their status.',
  },
  received: {
    title: 'No received payments yet',
    description: 'Payments sent to you will be listed here once they are on the way.',
  },
  requests: {
    title: 'No payment requests yet',
    description: 'Payment links you create to ask for money will be listed here.',
  },
};

/** `?filter=` from the address, falling back to All for anything unknown. */
export function parseHistoryFilter(value: string | string[] | undefined): HistoryFilter {
  const one = Array.isArray(value) ? value[0] : value;
  return HISTORY_TABS.find((t) => t.id === one)?.id ?? 'all';
}

export const historyHref = (filter: HistoryFilter): string =>
  filter === 'all' ? '/app/history' : `/app/history?filter=${filter}`;

export const TYPE_LABEL = { SENT: 'Sent', RECEIVED: 'Received', REQUEST: 'Request' } as const;

/** The other side in words: a name, else an email, else a shortened address (0x1234…abcd). `secondary` is a smaller second line. */
export function counterpartyText(e: HistoryEntryView): {
  primary: string;
  secondary: string | null;
  /** Which line holds the shortened address (so it is drawn in the address font and gets the copy button), if any. */
  addressLine: 'primary' | 'secondary' | null;
  /** The full address, for the copy button on that line. */
  copyAddress: string | null;
} {
  const { name, email, address } = e.counterparty;
  if (e.type === 'REQUEST') {
    return {
      primary: e.detail ?? 'Payment link',
      secondary: 'Payment link',
      addressLine: null,
      copyAddress: null,
    };
  }
  const short = address ? shortAddress(address) : null;
  if (name && email)
    return { primary: name, secondary: email, addressLine: null, copyAddress: null };
  if (name) {
    return {
      primary: name,
      secondary: short,
      addressLine: short ? 'secondary' : null,
      copyAddress: address,
    };
  }
  if (email) {
    return {
      primary: email,
      secondary: short,
      addressLine: short ? 'secondary' : null,
      copyAddress: address,
    };
  }
  if (short)
    return { primary: short, secondary: e.detail, addressLine: 'primary', copyAddress: address };
  return {
    primary: e.type === 'SENT' ? 'Payment sent' : 'Payment received',
    secondary: e.detail,
    addressLine: null,
    copyAddress: null,
  };
}

/** A payment link's status, in the same badge language as payments (a status is never colour alone). */
export const REQUEST_STATUS_LOOK: Record<
  string,
  { tone: BadgeTone; label: string; icon: BadgeIcon }
> = {
  ACTIVE: { tone: 'info', label: 'Awaiting payment', icon: 'clock' },
  PAID: { tone: 'success', label: 'Paid', icon: 'check' },
  EXPIRED: { tone: 'neutral', label: 'Expired', icon: 'clock' },
  DISABLED: { tone: 'neutral', label: 'Disabled', icon: 'ban' },
};
