import type { ReactNode } from 'react';

/** Page title (h1, 28/36 semibold), an optional one-line description, and an optional primary action. */
export function PageHeader({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
      <div>
        <h1 className="text-h1 font-semibold text-text">{title}</h1>
        {description ? <p className="mt-1 text-body text-text-muted">{description}</p> : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}
