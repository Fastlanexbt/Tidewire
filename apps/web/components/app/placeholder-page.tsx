import type { ReactNode } from 'react';
import { EmptyState } from '@/components/ui/empty-state';
import { PageHeader } from './page-header';

/**
 * A core page whose real content arrives in a later milestone (M5 to M10). It keeps navigation complete and says
 * so plainly: no invented rows, numbers or buttons that do nothing (CLAUDE.md rule 11).
 */
export function PlaceholderPage({
  title,
  description,
  emptyTitle,
  emptyDescription,
  action,
  children,
}: {
  title: string;
  description: string;
  emptyTitle: string;
  emptyDescription: string;
  action?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="space-y-6">
      <PageHeader title={title} description={description} action={action} />
      {children}
      <EmptyState
        title={emptyTitle}
        description={`${emptyDescription} This page is still being built.`}
      />
    </div>
  );
}
