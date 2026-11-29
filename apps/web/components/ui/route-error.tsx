'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useTransition } from 'react';
import { ButtonLink } from '@/components/ui/button-link';
import { ErrorState } from '@/components/ui/empty-state';
import { Button } from '@/components/ui/primitives';
import { StatusPage } from '@/components/ui/status-page';

/**
 * The ONE error screen behind every `error.tsx` (root, Individual, Business, public pay pages, auth). It never shows the
 * error itself, only a calm message, a short reference ("Ref: ab12cd") that matches the server log line, a "Try again" that
 * re-requests the page from the server, and a "Go to home".
 *
 * The reference is Next's own `digest` for an error thrown on the server (Next prints the same digest next to the real error in
 * the runtime log). An error that happened in the browser has no digest, so a short one is made here and written to the
 * browser console together with the error, so it can still be matched.
 */

/** A short reference for an error that has no server digest: six lowercase letters and digits. */
export function makeRef(random: () => number = Math.random): string {
  return Array.from(
    { length: 6 },
    () => 'abcdefghjkmnpqrstuvwxyz23456789'[Math.floor(random() * 31)],
  ).join('');
}

/** "ab12cd" from whatever digest Next gives (a long number as a string): the first six characters. */
export function shortRef(digest: string | undefined, fallback: string): string {
  const clean = (digest ?? '')
    .replace(/[^a-z0-9]/gi, '')
    .slice(0, 6)
    .toLowerCase();
  return clean.length >= 4 ? clean : fallback;
}

export function RouteError({
  error,
  reset,
  homeHref,
  homeLabel = 'Go to home',
  variant = 'page',
}: {
  error: Error & { digest?: string };
  reset: () => void;
  /** Where "Go to home" leads: `/` for the public site and pay pages, `/continue` inside the apps (it picks the right home). */
  homeHref: string;
  homeLabel?: string;
  /** `page` is a full screen; `inline` sits inside a shell (the navigation stays usable). */
  variant?: 'page' | 'inline';
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const fallback = useMemo(() => makeRef(), []);
  const ref = shortRef(error.digest, fallback);

  useEffect(() => {
    // Only the reference and the error's name go to the console, never its message or any data.
    console.error(`[tidewire] Something went wrong. Ref: ${ref} (${error.name})`);
  }, [error, ref]);

  const tryAgain = () =>
    startTransition(() => {
      // A server error is not fixed by re-rendering the same client tree: ask the server for the page again first.
      router.refresh();
      reset();
    });

  const actions = (
    <>
      <Button full={false} size="lg" busy={pending} onClick={tryAgain}>
        Try again
      </Button>
      <ButtonLink href={homeHref} variant="secondary" size="lg">
        {homeLabel}
      </ButtonLink>
    </>
  );

  if (variant === 'inline') {
    return (
      <div className="mx-auto max-w-xl">
        <ErrorState
          title="Something went wrong"
          description="Nothing was sent or taken from your wallet. Try again in a moment."
          requestId={ref}
          action={<div className="flex flex-wrap items-center justify-center gap-3">{actions}</div>}
        />
      </div>
    );
  }
  return (
    <StatusPage code="500" title="Something went wrong" errorId={ref} actions={actions}>
      Nothing was sent or taken from your wallet. Try again in a moment.
    </StatusPage>
  );
}
