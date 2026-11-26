'use client';

import { Button } from '@/components/ui/primitives';
import { ErrorState } from '@/components/ui/empty-state';

/** A page threw: say so calmly, offer the retry, and show the digest (an opaque id) for support, never the error. */
export default function PageError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <ErrorState
      requestId={error.digest}
      action={
        <Button full={false} onClick={reset}>
          Try again
        </Button>
      }
    />
  );
}
