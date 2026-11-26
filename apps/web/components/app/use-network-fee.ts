'use client';

import { useEffect, useState } from 'react';
import { api } from '@/lib/api-client';

export interface NetworkFeeNote {
  /** "about 0.01 USD" */
  display: string;
  /** Where the price came from: the QIE Oracle, or QIEDEX when the oracle was stale or unreadable. */
  source: 'oracle' | 'qiedex';
}

type Estimate =
  | {
      available: true;
      usd: { units: string; display: string };
      source: 'oracle' | 'qiedex';
      ageSeconds: number;
    }
  | { available: false; reason: string };

/**
 * The network-fee ESTIMATE in US dollars (QIE Oracle, or QIEDEX when the oracle is stale), for review screens. It shows nothing at all, not even a
 * placeholder, whenever the server says it cannot be trusted (neither source available, or both fresh and more than 5% apart). It is an estimate paid to the QIE network from the person's wallet, never a Tidewire fee, and it is
 * never used for a payment amount.
 */
export function useNetworkFee(
  action: 'payout' | 'pay' | 'batch',
  lines = 1,
): NetworkFeeNote | undefined {
  const [note, setNote] = useState<NetworkFeeNote | undefined>(undefined);
  useEffect(() => {
    let cancelled = false;
    api
      .get<Estimate>(`/api/v1/network-fee?action=${action}&lines=${lines}`)
      .then((e) => {
        if (!cancelled)
          setNote(e.available ? { display: e.usd.display, source: e.source } : undefined);
      })
      .catch(() => {
        if (!cancelled) setNote(undefined);
      });
    return () => {
      cancelled = true;
    };
  }, [action, lines]);
  return note;
}
