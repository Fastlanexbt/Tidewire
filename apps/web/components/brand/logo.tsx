/**
 * The Tidewire wordmark with the amber signal dot (the "wire's signal light", DESIGN_SYSTEM §1). Amber is only ever
 * the dot, never text on white. `tone="light"` is for dark surfaces such as the sidebar.
 */
export function Logo({
  tone = 'dark',
  className = '',
}: {
  tone?: 'dark' | 'light';
  className?: string;
}) {
  return (
    <span
      className={`inline-flex items-center gap-2 text-h2 font-semibold tracking-tight ${
        tone === 'light' ? 'text-text-inverse' : 'text-brand-600'
      } ${className}`}
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        className="size-6"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
      >
        <path d="M2 9c3.3-4 6.7-4 10 0s6.7 4 10 0" strokeLinecap="round" />
        <path d="M2 16c3.3-4 6.7-4 10 0s6.7 4 10 0" strokeLinecap="round" opacity="0.55" />
      </svg>
      <span>
        Tidewire<span className="text-accent-400">.</span>
      </span>
    </span>
  );
}
