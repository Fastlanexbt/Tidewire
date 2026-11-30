'use client';

import { useEffect, useRef, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import { api } from '@/lib/api-client';
import { askAboutRows, confirmingKeys, mergeAnswers } from './confirming-rows';
import type { ConfirmedPayment, WatchedRow } from './confirming-rows';
import type { ConfirmProgress } from './describe';

/** How often History and Home look at their "Confirming" rows (3 to 5 seconds; no reload needed). */
export const ENTRIES_POLL_MS = 4_000;

/**
 * While any row is "Confirming on QIE", asks the server about it every few seconds (POST /api/v1/payments/{id}/confirm: the
 * server reads the chain itself and applies the chain's own event once it is deep enough) and writes the answer into the
 * rows. When no row is confirming any more the polling stops by itself; nothing needs a reload.
 * Returns the confirmation progress per row key, for the "1/3" caption.
 */
export function useConfirmingEntries<T extends WatchedRow>(
  entries: readonly T[],
  setEntries: Dispatch<SetStateAction<T[]>>,
  intervalMs: number = ENTRIES_POLL_MS,
): Record<string, ConfirmProgress> {
  const [progress, setProgress] = useState<Record<string, ConfirmProgress>>({});
  const keys = confirmingKeys(entries);
  const keysRef = useRef(keys);
  // The rows to ask about next round, kept in a ref so the polling is not restarted every time a row changes.
  useEffect(() => {
    keysRef.current = keys;
  });
  const active = keys.length > 0;

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const round = async () => {
      const answered = await askAboutRows(keysRef.current, (id) =>
        api.post<ConfirmedPayment>(`/api/v1/payments/${id}/confirm`, {}),
      );
      if (cancelled) return;
      if (answered.length > 0) {
        setProgress((current) => ({
          ...current,
          ...Object.fromEntries(answered.map(([key, r]) => [key, r.progress])),
        }));
        setEntries((current) => mergeAnswers(current, answered));
      }
      timer = setTimeout(() => void round(), intervalMs);
    };
    timer = setTimeout(() => void round(), 0);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [active, intervalMs, setEntries]);

  return progress;
}
