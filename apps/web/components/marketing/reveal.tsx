'use client';

import { useEffect, useRef } from 'react';
import type { CSSProperties, ReactNode } from 'react';

/**
 * Fade-and-rise on scroll (landing.css, [data-reveal]). Without JavaScript, or with prefers-reduced-motion, content is
 * simply visible. With JavaScript an element that is below the fold is armed ("pending": hidden and shifted) and an
 * IntersectionObserver reveals it once, `delay` ms after it enters the viewport (stagger siblings by 90 to 120 ms).
 * The DOM attribute is set directly (no React state), so a reveal never re-renders anything.
 */
export function Reveal({
  children,
  delay = 0,
  from,
  className = '',
}: {
  children: ReactNode;
  /** Milliseconds to wait once visible, to stagger neighbours. */
  delay?: number;
  /** Slide in from a side instead of rising (the story timeline alternates). */
  from?: 'left' | 'right';
  className?: string;
}) {
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce || typeof IntersectionObserver === 'undefined') {
      el.dataset.reveal = 'in';
      return;
    }
    // Already on screen when the page loads: leave it visible (the hero has its own load animation).
    if (el.getBoundingClientRect().top < window.innerHeight * 0.9) {
      el.dataset.reveal = 'in';
      return;
    }
    el.dataset.reveal = 'pending';
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          // Two frames: let the browser paint the hidden state, so the transition has something to run from.
          requestAnimationFrame(() =>
            requestAnimationFrame(() => {
              el.dataset.reveal = 'in';
            }),
          );
          observer.disconnect();
        }
      },
      { rootMargin: '0px 0px -8% 0px', threshold: 0.12 },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const style = { '--reveal-delay': `${delay}ms` } as CSSProperties;
  return (
    <div ref={ref} data-reveal-from={from} style={style} className={className}>
      {children}
    </div>
  );
}
