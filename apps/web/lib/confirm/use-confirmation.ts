'use client';

import { useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api-client';
import { pollDelayMs } from './confirming-rows';
import type { ConfirmProgress } from './describe';

/** Every confirm endpoint answers `{ progress, <the payment or batch> }`. */
export interface ConfirmResponse {
  progress: ConfirmProgress;
}

/**
 * Asks the server "where is my transaction?" until `active` turns false. Each call is POST to a confirm endpoint: the server
 * reads the chain itself and, once the transaction is deep enough, applies its events (the browser's only input is the click
 * on Send that made the transaction). One request at a time, never overlapping; a failed request is simply retried.
 */
export function useTxConfirmation<R extends ConfirmResponse>(options: {
  /** The confirm endpoint, or null to stay idle. */
  url: string | null;
  body?: unknown;
  /** False once the thing is final: the polling stops and no further request is made. */
  active: boolean;
  /** Called with every answer (set your payment or batch state from it). */
  onResult: (response: R) => void;
}): { progress: ConfirmProgress | null; elapsedMs: number } {
  const { url, body, active, onResult } = options;
  const [progress, setProgress] = useState<ConfirmProgress | null>(null);
  const [elapsedMs, setElapsedMs] = useState(0);
  const onResultRef = useRef(onResult);
  // The latest callback, kept in a ref so a new function each render does not restart the polling.
  useEffect(() => {
    onResultRef.current = onResult;
  });
  const bodyKey = JSON.stringify(body ?? {});

  useEffect(() => {
    if (!url || !active) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const started = Date.now();
    const tick = async () => {
      try {
        const response = await api.post<R>(url, JSON.parse(bodyKey) as unknown);
        if (cancelled) return;
        setProgress(response.progress);
        onResultRef.current(response);
      } catch {
        // A missed answer is harmless; the next one asks again.
      }
      if (cancelled) return;
      const elapsed = Date.now() - started;
      setElapsedMs(elapsed);
      timer = setTimeout(() => void tick(), pollDelayMs(elapsed));
    };
    void tick();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [url, active, bodyKey]);

  return { progress, elapsedMs };
}
