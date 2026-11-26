/**
 * Class names for buttons and button-like links (DESIGN_SYSTEM §3: primary, secondary, ghost, destructive, link;
 * sizes sm/md/lg). Plain strings, no React, so server components can style a `<Link>` as a button too.
 * Touch targets: the md and lg sizes are at least 40px tall; public pages use lg (48px).
 */
export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'destructive' | 'link';
export type ButtonSize = 'sm' | 'md' | 'lg';

const variants: Record<ButtonVariant, string> = {
  primary: 'bg-brand-600 text-text-inverse hover:bg-brand-700 disabled:bg-brand-200',
  secondary:
    'bg-surface text-text border border-border-strong hover:bg-surface-2 disabled:text-text-subtle',
  ghost: 'bg-transparent text-text hover:bg-surface-2 disabled:text-text-subtle',
  destructive: 'bg-danger-600 text-text-inverse hover:opacity-90 disabled:opacity-50',
  link: 'bg-transparent text-brand-600 underline underline-offset-4 hover:text-brand-700',
};

const sizes: Record<ButtonSize, string> = {
  sm: 'h-8 px-3 text-caption',
  md: 'h-10 px-4 text-body',
  lg: 'h-12 px-6 text-body-lg',
};

export function buttonClass({
  variant = 'primary',
  size = 'md',
  full = false,
  className = '',
}: {
  variant?: ButtonVariant;
  size?: ButtonSize;
  full?: boolean;
  className?: string;
} = {}): string {
  return [
    'inline-flex items-center justify-center gap-2 rounded-md font-semibold whitespace-nowrap transition-colors duration-150 disabled:cursor-not-allowed',
    // A link-style button is inline text: no fixed height or padding (so no height utilities to conflict with).
    variant === 'link' ? 'text-body' : sizes[size],
    variants[variant],
    full ? 'w-full' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');
}
