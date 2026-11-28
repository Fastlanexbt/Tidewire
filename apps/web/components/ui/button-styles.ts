/**
 * Class names for buttons and button-like links (DESIGN_SYSTEM §3). Plain strings, no React, so server components
 * can style a `<Link>` as a button too. Buttons are pills: the shape is the `--radius-button` token.
 *
 *   primary    sea-green pill (the main action everywhere in the app)
 *   dark       deepest sea-green pill (the nav's "Sign in", closing cards)
 *   white      white pill, for use on dark surfaces such as the hero
 *   secondary  light pill with a border
 *   ghost, destructive, link as before
 *
 * Touch targets: the md and lg sizes are at least 40px tall; public pages use lg (48px).
 */
export type ButtonVariant =
  'primary' | 'dark' | 'white' | 'secondary' | 'ghost' | 'destructive' | 'link';
export type ButtonSize = 'sm' | 'md' | 'lg';

const variants: Record<ButtonVariant, string> = {
  primary: 'bg-brand-600 text-text-inverse hover:bg-brand-700 disabled:bg-brand-200',
  dark: 'bg-brand-900 text-text-inverse hover:bg-brand-950 disabled:bg-brand-200',
  // On a dark surface the white pill lifts 2px with a stronger shadow on hover and keyboard focus (no lift when reduced motion).
  white:
    'bg-surface text-brand-900 hover:bg-brand-50 hover:-translate-y-0.5 hover:shadow-(--shadow-pill-lift) focus-visible:-translate-y-0.5 focus-visible:shadow-(--shadow-pill-lift) motion-reduce:hover:translate-y-0 motion-reduce:focus-visible:translate-y-0 disabled:text-text-subtle',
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
    // 150ms colour change and a subtle press (scale 0.98); both are switched off by prefers-reduced-motion.
    'inline-flex items-center justify-center gap-2 rounded-button font-semibold whitespace-nowrap transition-[background-color,color,transform,translate,scale,box-shadow] duration-150 active:scale-[0.98] disabled:cursor-not-allowed',
    // A link-style button is inline text: no fixed height or padding (so no height utilities to conflict with).
    variant === 'link' ? 'text-body' : sizes[size],
    variants[variant],
    full ? 'w-full' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');
}
