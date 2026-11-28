/** Loading placeholders. They are decorative: the region that owns them sets aria-busy and a label. */
export function Skeleton({ className = '' }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={`rounded-input bg-surface-2 [animation:tw-skeleton_1.4s_ease-in-out_infinite] ${className}`}
    />
  );
}

export function TableSkeleton({ rows = 5, columns = 4 }: { rows?: number; columns?: number }) {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Loading"
      className="divide-y divide-border rounded-card border border-border bg-surface"
    >
      {Array.from({ length: rows }, (_, row) => (
        <div
          key={row}
          className="grid gap-4 px-4 py-3"
          style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
        >
          {Array.from({ length: columns }, (_, col) => (
            <Skeleton key={col} className="h-4" />
          ))}
        </div>
      ))}
    </div>
  );
}

/** A page-sized skeleton: title, a row of stat cards, then a table. */
export function PageSkeleton() {
  return (
    <div role="status" aria-busy="true" aria-label="Loading page" className="space-y-6">
      <div className="space-y-2">
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-4 w-80 max-w-full" />
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <Skeleton className="h-24" />
        <Skeleton className="h-24" />
        <Skeleton className="h-24" />
      </div>
      <TableSkeleton />
    </div>
  );
}
