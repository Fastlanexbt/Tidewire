import type { ReactNode } from 'react';

/**
 * The page header pattern: a mono eyebrow (the section), the page title (h1), a short helper line, and the primary
 * action on the right. On a phone the action drops below the title.
 */
export function PageHeader({
  title,
  description,
  action,
  eyebrow,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  eyebrow?: string;
}) {
  return (
    <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {eyebrow ? <p className="t-eyebrow mb-2 text-text-muted">{eyebrow}</p> : null}
        <h1 className="text-[30px] font-semibold leading-9 tracking-[-0.03em] text-text">
          {title}
        </h1>
        {description ? (
          <p className="mt-1.5 max-w-2xl text-body-lg text-text-muted">{description}</p>
        ) : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}
