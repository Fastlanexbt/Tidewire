'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Logo } from '@/components/brand/logo';
import { ButtonLink } from '@/components/ui/button-link';
import { isMenuOpen, menuLinks, NAV_SECTIONS } from '@/lib/nav-menu';

/**
 * A floating, centred pill fixed 16px from the top, in frosted glass. The link for the section in view gets a small
 * highlight that slides between links (200ms). The highlight is positioned from the observer callback through CSS
 * variables, so scrolling never re-renders the page.
 *
 * On phones the links fold into a hamburger button (three lines that turn into an X in 200ms) beside "Sign in". It opens
 * a panel under the pill. The panel closes on a link click, Escape, a click outside, focus leaving it, and moving to
 * another page; focus goes into it on open and back to the button on close. The page behind is never locked, so the
 * scroll position does not move.
 *
 * Section links are `#id` on the landing page and `/#id` everywhere else, so the same nav works on the content pages.
 */
export function SiteNav() {
  // Outside the app router (a server-render test) there is no pathname: treat that as the landing page.
  const pathname = usePathname() ?? '/';
  const onLanding = pathname === '/';
  const [active, setActive] = useState<string | null>(null);
  const [openedOn, setOpenedOn] = useState<string | null>(null);
  const open = isMenuOpen(openedOn, pathname);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLElement | null>(null);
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

  const closeMenu = useCallback((returnFocus: boolean) => {
    setOpenedOn(null);
    if (returnFocus) buttonRef.current?.focus();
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

  // While the menu is open: Escape and a press outside close it, and focus moves into the panel.
  useEffect(() => {
    if (!open) return;
    panelRef.current?.querySelector<HTMLElement>('a')?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeMenu(true);
    };
    const onPointer = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) closeMenu(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPointer);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPointer);
    };
  }, [open, closeMenu]);

  const base = onLanding ? '' : '/';
  const links = menuLinks(onLanding);

  return (
    <div
      ref={rootRef}
      className="tw-nav"
      onBlur={(event) => {
        // Tabbing out of the nav closes the menu (a null target is a click on plain text: ignore it).
        const next = event.relatedTarget as Node | null;
        if (open && next && rootRef.current && !rootRef.current.contains(next)) closeMenu(false);
      }}
    >
      <div className="tw-nav-pill">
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
          <button
            ref={buttonRef}
            type="button"
            aria-label={open ? 'Close menu' : 'Open menu'}
            aria-expanded={open}
            aria-controls={open ? 'nav-menu' : undefined}
            onClick={() => (open ? closeMenu(true) : setOpenedOn(pathname))}
            className="tw-burger md:hidden"
          >
            <span aria-hidden="true" className="tw-burger-bars">
              <span />
              <span />
              <span />
            </span>
          </button>
          <ButtonLink href="/login" variant="dark" size="md">
            Sign in
          </ButtonLink>
        </div>
      </div>

      {open ? (
        <nav ref={panelRef} id="nav-menu" aria-label="Menu" className="tw-nav-menu md:hidden">
          <ul>
            {links.map((link) => (
              <li key={link.href}>
                {link.section ? (
                  <a href={link.href} onClick={() => closeMenu(true)} className="tw-menu-link">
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
            Open your account
          </ButtonLink>
        </nav>
      ) : null}
    </div>
  );
}
