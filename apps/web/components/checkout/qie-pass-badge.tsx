import { passBadge } from '@tidewire/core/identity';
import type { PassStatus } from '@tidewire/core/identity';

/**
 * "Verified with QIE Pass" (QIE_ECOSYSTEM.md §5). ONLY a real `'verified'` answer from the QIE ID / QIE Pass adapter earns
 * a badge. `'unverified'` and `'unknown'` render NOTHING: an absent badge never implies someone is unverified, and a made-up
 * one would be a lie. Until QIE publishes a resolver, the adapter answers `'unknown'` for everyone, so no badge appears
 * anywhere. This is the only place the badge text exists (a test enforces it).
 */
export function QiePassBadge({ status = 'unknown' }: { status?: PassStatus }) {
  if (passBadge(status) === null) return null;
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-success-600/30 bg-success-50 px-2 py-0.5 text-caption font-medium text-success-600">
      <span aria-hidden="true">✓</span> Verified with QIE Pass
    </span>
  );
}
