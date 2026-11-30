/**
 * What a wallet control draws while the connection is being restored (the page is hydrating, or wagmi is reconnecting the last
 * wallet): a quiet pulsing bar, never "Connect a wallet" (a reload must not flash the prompt for a wallet that is about to be there).
 */
export function ConnectionSkeleton({ className = 'h-11 w-full max-w-xs' }: { className?: string }) {
  return (
    <div
      role="status"
      aria-busy="true"
      className={`motion-safe:animate-pulse rounded-input bg-surface-2 ${className}`}
    >
      <span className="sr-only">Checking your wallet…</span>
    </div>
  );
}
