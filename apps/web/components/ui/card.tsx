import type { ReactNode } from 'react';

/** A surface: white card, 1px border, soft shadow. Padding 24 (16 on phones), per DESIGN_SYSTEM §2 spacing. */
export function Card({
  children,
  className = '',
  as: Tag = 'div',
}: {
  children: ReactNode;
  className?: string;
  as?: 'div' | 'section' | 'article';
}) {
  return (
    <Tag className={`rounded-lg border border-border bg-surface p-4 shadow-xs sm:p-6 ${className}`}>
      {children}
    </Tag>
  );
}

export function CardTitle({ children, id }: { children: ReactNode; id?: string }) {
  return (
    <h2 id={id} className="text-h2 font-semibold text-text">
      {children}
    </h2>
  );
}
