import Link from 'next/link';

/**
 * The header of every Individual sub-page (Send, Receive, Swap, History and their steps): a round back button on the left and
 * a centered title. The title keeps clear of the button on both sides, so a long one wraps instead of running under it.
 */
export function SubPageHeader({
  title,
  backHref = '/home',
  backLabel = 'Back',
}: {
  title: string;
  /** Where the back button goes: Home for a top-level page, the hub for a page inside it. */
  backHref?: string;
  backLabel?: string;
}) {
  return (
    <div className="relative mb-6 flex min-h-11 items-center justify-center">
      <Link
        href={backHref}
        aria-label={backLabel}
        className="absolute left-0 flex size-11 items-center justify-center rounded-full border border-border-strong bg-surface text-text hover:bg-surface-2"
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          className="size-5"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M15 5l-7 7 7 7" />
        </svg>
      </Link>
      <h1 className="px-14 text-center text-h2 font-semibold text-text">{title}</h1>
    </div>
  );
}
