'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Logo } from '@/components/brand/logo';
import { ButtonLink } from '@/components/ui/button-link';
import { Popover } from '@/components/ui/popover';
import { menuLinks, NAV_SECTIONS } from '@/lib/nav-menu';

/**
 * A floating, centred pill fixed 16px from the top, in frosted glass. The link for the section in view gets a small
 * highlight that slides between links (200ms). The highlight is positioned from the observer callback through CSS
 * variables, so scrolling never re-renders the page.
 *
 * On phones the links fold into a hamburger button (three lines that turn into an X in 200ms) beside "Sign in". It opens
 * the app's ONE shared menu overlay (components/ui/popover.tsx): a sheet through a portal, fixed directly under the pill, full
 * width with 16px side margins and a dim backdrop. It closes on a link click, Escape, an outside tap and moving to another
 * page, keeps Tab inside while open, and returns focus to the button. The page behind is never locked, so the scroll position
 * does not move.
 *
 * Section links are `#id` on the landing page and `/#id` everywhere else, so the same nav works on the content pages.
 */
export function SiteNav() {
  // Outside the app router (a server-render test) there is no pathname: treat that as the landing page.
  const pathname = usePathname() ?? '/';
  const onLanding = pathname === '/';
  const [active, setActive] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const activeRef = useRef<string | null>(null);

  const place = useCallback((id: string | null) => {
    const list = listRef.current;
    if (!list) return;
    const link = id ? list.querySelector<HTMLElement>(`[data-nav="${id}"]`) : null;
    if (!link || link.offsetWidth === 0) {
      list.style.setProperty('--hl-o', '0');
      return;
    }
    list.style.setProperty('--hl-x', `${link.offsetLeft}px`);
    list.style.setProperty('--hl-w', `${link.offsetWidth}px`);
    list.style.setProperty('--hl-o', '1');
  }, []);

  useEffect(() => {
    const targets = ['top', ...NAV_SECTIONS.map((s) => s.id)]
      .map((id) => document.getElementById(id))
      .filter((el): el is HTMLElement => el !== null);
    // A section is "in view" while it crosses a band around the upper-middle of the screen.
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const id = entry.target.id === 'top' ? null : entry.target.id;
          activeRef.current = id;
          setActive(id);
          place(id);
        }
      },
      { rootMargin: '-35% 0px -55% 0px' },
    );
    targets.forEach((el) => observer.observe(el));
    const onResize = () => place(activeRef.current);
    window.addEventListener('resize', onResize);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', onResize);
    };
  }, [place]);

  const base = onLanding ? '' : '/';
  const links = menuLinks(onLanding);

  return (
    <div className="tw-nav">
      <div className="tw-nav-pill" data-menu-anchor="" data-menu-gap="8">
        <Link href="/" aria-label="Tidewire home" className="rounded-full">
          <Logo />
        </Link>

        <nav aria-label="Page sections" className="hidden md:block">
          <div ref={listRef} className="tw-nav-links">
            <span aria-hidden="true" className="tw-nav-hl" />
            {NAV_SECTIONS.map((section) => (
              <a
                key={section.id}
                href={`${base}#${section.id}`}
                data-nav={section.id}
                aria-current={active === section.id ? 'location' : undefined}
                className="tw-nav-link"
              >
                {section.label}
              </a>
            ))}
          </div>
        </nav>

        <div className="flex items-center gap-2">
          <Popover
            bare
            label="Site menu"
            triggerLabel={(open) => (open ? 'Close menu' : 'Open menu')}
            triggerClassName="tw-burger"
            panelId="nav-menu"
            align="right"
            trigger={
              <span aria-hidden="true" className="tw-burger-bars">
                <span />
                <span />
                <span />
              </span>
            }
          >
            <nav aria-label="Menu">
              <ul>
                {links.map((link) => (
                  <li key={link.href}>
                    {link.section ? (
                      <a href={link.href} className="tw-menu-link">
                        {link.label}
                      </a>
                    ) : (
                      <Link href={link.href} className="tw-menu-link">
                        {link.label}
                      </Link>
                    )}
                  </li>
                ))}
              </ul>
              <ButtonLink href="/register" variant="primary" size="lg" full className="mt-3">
                Get started
              </ButtonLink>
            </nav>
          </Popover>
          <ButtonLink href="/login" variant="dark" size="md">
            Sign in
          </ButtonLink>
        </div>
      </div>
    </div>
  );
}
