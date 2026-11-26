import Link from 'next/link';
import type { ComponentProps } from 'react';
import { buttonClass } from './button-styles';
import type { ButtonSize, ButtonVariant } from './button-styles';

/** A Next `<Link>` that looks like a Button. Usable from server components. */
export function ButtonLink({
  variant = 'primary',
  size = 'md',
  full = false,
  className = '',
  ...props
}: {
  variant?: ButtonVariant;
  size?: ButtonSize;
  full?: boolean;
} & ComponentProps<typeof Link>) {
  return <Link {...props} className={buttonClass({ variant, size, full, className })} />;
}

/** The same, for an external URL (opens in a new tab safely). */
export function ExternalButtonLink({
  variant = 'secondary',
  size = 'md',
  full = false,
  className = '',
  children,
  ...props
}: {
  variant?: ButtonVariant;
  size?: ButtonSize;
  full?: boolean;
} & Omit<ComponentProps<'a'>, 'target' | 'rel'>) {
  return (
    <a
      {...props}
      target="_blank"
      rel="noreferrer noopener"
      className={buttonClass({ variant, size, full, className })}
    >
      {children}
    </a>
  );
}
