'use client';

import { ButtonLink } from '@/components/ui/button-link';
import { Button } from '@/components/ui/primitives';
import { StatusPage } from '@/components/ui/status-page';

/** 500: a page threw. Calm words, a retry, the opaque digest for support, never the error itself. */
export default function RootError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <StatusPage
      code="500"
      title="Something went wrong on our side"
      errorId={error.digest}
      actions={
        <>
          <Button full={false} size="lg" onClick={reset}>
            Try again
          </Button>
          <ButtonLink href="/" variant="secondary" size="lg">
            Go to the home page
          </ButtonLink>
        </>
      }
    >
      Nothing was sent or taken from your wallet. Try again in a moment; if it keeps happening,
      quote the error id below to support.
    </StatusPage>
  );
}
