import type { ReactNode } from 'react';
import { Reveal } from './reveal';

/** Small shared pieces of the landing page: the section wrapper, the icon tile and the icon set. */

/**
 * A landing section: a mono eyebrow, a big heading, then the content. The heading and eyebrow rise in on scroll.
 * `tone="dark"` is for sections on the deep sea-green band.
 */
export function Section({
  id,
  eyebrow,
  title,
  intro,
  children,
  tone = 'light',
  narrow = false,
}: {
  id: string;
  eyebrow: string;
  title: ReactNode;
  intro?: ReactNode;
  children: ReactNode;
  tone?: 'light' | 'dark';
  narrow?: boolean;
}) {
  const dark = tone === 'dark';
  return (
    // overflow-x-clip: a card waiting to slide in from a side is shifted outside the section and must never widen the page.
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      className={`overflow-x-clip ${dark ? 'bg-brand-900' : ''}`}
    >
      <div
        className={`mx-auto px-4 py-20 lg:px-8 lg:py-28 ${narrow ? 'max-w-[860px]' : 'max-w-content'}`}
      >
        <Reveal className="mb-12 max-w-3xl">
          <p className={`t-eyebrow ${dark ? 'text-brand-200' : 'text-text-muted'}`}>{eyebrow}</p>
          <h2
            id={`${id}-title`}
            className={`t-section mt-4 ${dark ? 'text-text-inverse' : 'text-text'}`}
          >
            {title}
          </h2>
          {intro ? (
            <p
              className={`mt-5 max-w-2xl text-body-lg ${dark ? 'text-brand-100' : 'text-text-muted'}`}
            >
              {intro}
            </p>
          ) : null}
        </Reveal>
        {children}
      </div>
    </section>
  );
}

export type TileTone = 'green' | 'amber' | 'sage';

export function IconTile({ tone, icon }: { tone: TileTone; icon: IconName }) {
  return (
    <span className={`tw-tile tw-tile-${tone}`}>
      <Icon name={icon} />
    </span>
  );
}

/** A white card with an icon tile, a bold short title and grey body text. */
export function IconCard({
  tone,
  icon,
  title,
  children,
}: {
  tone: TileTone;
  icon: IconName;
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="tw-card tw-lift h-full">
      <IconTile tone={tone} icon={icon} />
      <h3 className="mt-6 text-[20px] font-semibold leading-7 tracking-tight text-text">{title}</h3>
      <p className="mt-2 text-body-lg text-text-muted">{children}</p>
    </div>
  );
}

export type IconName =
  | 'clock'
  | 'coins'
  | 'eye'
  | 'globe'
  | 'swap'
  | 'shield'
  | 'doc'
  | 'link'
  | 'check'
  | 'users'
  | 'store'
  | 'code';

const PATHS: Record<IconName, ReactNode> = {
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </>
  ),
  coins: (
    <>
      <ellipse cx="9" cy="7" rx="6" ry="3" />
      <path d="M3 7v5c0 1.7 2.7 3 6 3s6-1.3 6-3V7M15 11c3.3 0 6 1.3 6 3s-2.7 3-6 3c-1.3 0-2.5-.2-3.5-.6M3 12v5c0 1.7 2.7 3 6 3 1.4 0 2.7-.2 3.7-.6" />
    </>
  ),
  eye: (
    <>
      <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  globe: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9S14.5 18.4 12 21c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z" />
    </>
  ),
  swap: (
    <>
      <path d="M4 8h13l-3-3M20 16H7l3 3" />
    </>
  ),
  shield: (
    <>
      <path d="M12 3l8 3v6c0 4.5-3.2 8-8 9-4.8-1-8-4.5-8-9V6l8-3z" />
      <path d="M8.5 12l2.5 2.5L15.5 10" />
    </>
  ),
  doc: (
    <>
      <path d="M7 3h7l4 4v14H7z" />
      <path d="M14 3v4h4M10 12h5M10 16h5" />
    </>
  ),
  link: (
    <>
      <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" />
      <path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />
    </>
  ),
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  users: (
    <>
      <circle cx="9" cy="8" r="3.2" />
      <path d="M3 20c.6-3.4 3-5 6-5s5.4 1.6 6 5M16 5.2a3.2 3.2 0 0 1 0 5.6M18 15.4c1.8.7 2.8 2.2 3 4.6" />
    </>
  ),
  store: (
    <>
      <path d="M4 9l1.5-5h13L20 9M4 9v11h16V9M4 9c0 1.7 1.3 3 2.7 3S9.3 10.7 9.3 9c0 1.7 1.3 3 2.7 3s2.7-1.3 2.7-3c0 1.7 1.3 3 2.7 3S20 10.7 20 9" />
      <path d="M10 20v-5h4v5" />
    </>
  ),
  code: <path d="M8 8l-4 4 4 4M16 8l4 4-4 4M13.5 5l-3 14" />,
};

export function Icon({ name, className = 'size-6' }: { name: IconName; className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {PATHS[name]}
    </svg>
  );
}
