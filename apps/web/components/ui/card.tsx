import type { ReactNode } from 'react';

/**
 * A surface. `default` is the app's white card (1px border, soft shadow, padding 24, 16 on phones); `soft` is the
 * reskin's card (radius 28, a faint pale wash at the top, a very soft shadow); `dark` sits on dark sea-green surfaces.
 * The look of `soft` and `dark` lives in landing.css (.tw-card, .tw-card-dark).
 */
export function Card({
  children,
  className = '',
  as: Tag = 'div',
  variant = 'default',
}: {
  children: ReactNode;
  className?: string;
  as?: 'div' | 'section' | 'article';
  variant?: 'default' | 'soft' | 'dark';
}) {
  const look =
    variant === 'soft'
      ? 'tw-card'
      : variant === 'dark'
        ? 'tw-card-dark'
        : 'rounded-xl border border-border bg-surface p-4 shadow-xs transition-colors duration-150 hover:border-border-strong has-[:focus-visible]:border-border-strong sm:p-6';
  return <Tag className={`${look} ${className}`}>{children}</Tag>;
}

export function CardTitle({ children, id }: { children: ReactNode; id?: string }) {
  return (
    <h2 id={id} className="text-h2 font-semibold text-text">
      {children}
    </h2>
  );
}
