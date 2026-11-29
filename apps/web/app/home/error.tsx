'use client';

import { RouteError } from '@/components/ui/route-error';

/** A page in this group threw: a calm message, a short Ref that matches the server log, "Try again" and "Go to home". */
export default function GroupError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return <RouteError error={error} reset={reset} homeHref="/continue" variant="inline" />;
}
