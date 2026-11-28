# Prompt for Claude Code: Tidewire UI reskin, phase 1 (landing + shared system)

Paste everything below the line into Claude Code in VS Code.

---

You are reskinning the Tidewire web app. The backend is finished and proven on QIE mainnet. **Do not touch the backend, contracts, packages/core, packages/chain, the worker, the database schema, auth logic, or any payment logic.** This task is visual only. Read CLAUDE.md first and obey it (never push or commit unless I ask, never read or print .env files, mainnet only).

## 0. Hard rules
1. **Keep Tidewire's current colour palette.** Warm off-white, deep sea-green, amber accent. Read `apps/web/app/tokens.css` first and reuse the existing colour tokens. You may add derived tokens (for example a darker sea-green for the hero, or a soft amber) but you must not change the hue of any existing colour.
2. All visual values live in `tokens.css`. No hard-coded hex values in components.
3. Do not commit, push or open PRs. Leave changes in the working tree.
4. Keep every existing route, form, server action and data call working. If a component has behaviour, keep it and only change its markup/classes.
5. Accessibility stays intact: contrast AA on all text (check white-on-photo text especially), visible focus rings, `prefers-reduced-motion` respected for every animation below.
6. When done run `pnpm lint`, `pnpm typecheck` and the web tests, and report results. If the Neon test database is slow, say so rather than hiding failures.

## 1. Design reference (inspected live, from my own Veylo app)
Take the structure, typography treatment and motion from this reference. Do not copy its navy or its purple/indigo accents. Map them to Tidewire colours as stated.

### Typography
- Replace Geist / Geist Mono with **Inter Tight** (weights 400, 500, 600) and **IBM Plex Mono** (400, 500). Load them with `next/font` and expose them as CSS variables in tokens.css. Keep Instrument Serif only if the current landing headline uses it; the new headline does not.
- Hero headline: **84px desktop, weight 600, letter-spacing -0.045em (about -3.8px), line-height 1.0**. Scale down fluidly with `clamp()` to about 44px on mobile.
- Section headings: same family, weight 500 to 600, letter-spacing -0.04em, line-height 1.05 to 1.1, clamp from 36px to 56px.
- Hero subtext: 19px, line-height about 1.55, muted colour, max-width 640px, centred.
- Eyebrow labels and stat labels: IBM Plex Mono, uppercase, 11 to 12px, letter-spacing about 0.12em, muted colour (for example "THE PROBLEM", "TREASURY BALANCE", "NOV 4 · NEW CONTRACTOR").
- Money amounts: Inter Tight, weight 600, tight tracking, tabular numerals (`font-variant-numeric: tabular-nums`).

### Nav
- A **floating, centred pill** fixed at the top (about 16px from the top edge), frosted glass: translucent light fill, `backdrop-filter: blur(16px)`, thin light border, soft shadow, full radius.
- Contents left to right: logo, links (15px, weight 400 to 500), then a dark filled **pill button** on the right ("Sign in").
- The link for the section currently in view gets a small light pill highlight behind it (animate the highlight sliding between links with a short transition, about 200ms). Use IntersectionObserver for the active section.
- Becomes a compact pill with a menu button on mobile.

### Hero
- Full-width dark section with a background photo, then a dashboard preview overlapping below it.
- Headline in two centred lines. Line one in near-white. Line two in the **amber accent** with a soft amber underline that fades out toward its right end.
- Subtext under it, then two actions side by side: a **white pill primary button** ("Open your account" or the existing primary action) and a **text link with an arrow and underline** ("See how it works ↓") that smooth-scrolls to the next section.
- Under the hero card area, a one-line proof strip: "Live on QIE mainnet · 2 real payments verified · QUSDC settlement". Link the transaction counts to the Blockscout transaction pages already recorded in `docs/MAINNET_LIVE_TEST.md` (use the real hashes there, never invent any).

### Hero photo (decided)
- Image: Unsplash photo "Woman using laptop and credit card on bed" by Vitaly Gariev (Unsplash License, free to use). I will download it and place it at `apps/web/public/img/hero.jpg`. Build the hero so it works with a file named exactly `hero.jpg`, and show a plain dark sea-green gradient if the file is missing (so the build never breaks).
- Treatment, applied in CSS, not by editing the file:
  - `object-fit: cover`, subject kept on the right side (`object-position: 70% 40%`).
  - `filter: blur(2px) brightness(0.45) saturate(0.7)`, and scale it slightly (1.04) so blur edges do not show.
  - An overlay gradient on top using the **deep sea-green token**: about 88% opaque at the top fading to about 68% at the bottom, so the hero reads as Tidewire green with the person as a soft shape.
  - Bottom edge fades into the off-white page background.
  - Use `next/image` with `priority`, `sizes="100vw"`, and a sensible `quality`. Add meaningful `alt` text only if the image conveys content; here it is decorative, so use `alt=""` and `aria-hidden`.
- Text on top must pass AA contrast. Verify it.

### Dashboard preview (landing)
A large rounded container (radius about 32px, 1px translucent border, soft inner glow) holding three cards on dark sea-green surfaces. Use **sample data, clearly labelled "Sample workspace"** under it, exactly like the reference:
1. **Wide card**: mono label "BALANCE", a big amount in QUSDC with a small pill badge "QUSDC on QIE", and three small stat tiles (Available, Reserved for invoices, Received this month), plus a footer line "Non-custodial · Only you can approve payments".
2. **Summary card**: mono label "SETTLEMENT · NOVEMBER", a headline like "5 invoices paid · $16,500.00", a sub line, and a green status dot line ("Every amount verified on-chain").
3. **Invoice card**: a gradient card with the Tidewire logo, an amber pill chip ("PAID" or "QUSDC"), a client name, an amount, and a "Paid · verified on QIE" line.
All labels mono uppercase, amounts large and tight. Cards use the existing surface tokens, not new colours.

### Landing sections (light off-white body, in this order)
Each section: mono eyebrow, then a big headline, then content. Cards are white, radius about 28px, very soft shadow, a faint pale gradient wash at the top, and a small rounded **gradient icon tile** (sea-green, amber and a third tint derived from existing tokens) above a bold short title and grey body text.
1. **The problem** (3 cards): cross-border bank fees and delays, slow settlement for freelancers and businesses, no clear proof a payment arrived. Write this from Tidewire's own idea in `docs/HACKATHON_SCOPE.md` and the README; do not invent claims.
2. **The solution** (3 cards): borderless QUSDC payments, pay with QIE through QIEDEX, non-custodial (only you can approve, the app server cannot move funds). Add one honest footnote line under them.
3. **How it works**: 4 numbered steps (circle number, title, short text) joined by a thin line. Circles stay grey until they scroll into view, then fill dark.
4. **A flow diagram panel** (light grey rounded panel): Payer → Tidewire router → Payee with a dashed animated line and small rounded node pills, adapted to Tidewire's flow (invoice, QUSDC, router, receipt).
5. **Three feature cards with small looping mini-diagrams**: "Invoice and get paid", "Pay with QIE" (QIE to QUSDC via QIEDEX), "Checked before you sign" (a checklist that ticks in, for example "4 of 4 passed": amount, token, chain, recipient).
6. **"One month with Tidewire" story**: vertical timeline with an outlined circle on a thin line; dark story cards alternate left and right, each with a mono date eyebrow ("NOV 1"), a bold title, and a soft grey paragraph on the other side. Cards contain realistic product detail (invoice created, payer pays QUSDC, receipt issued, ledger updated). Use two small circular avatar placeholders (initials on a tinted circle) instead of photos for now.
7. **Built for** (3 cards with bullet lists): freelancers and agencies, remote teams and DAOs, small businesses selling globally.
8. **FAQ**: rounded white rows (max-width about 860px) that expand with a "+" that rotates to "x". Use native `<details>` or an accessible disclosure. Questions about wallets, fees, who holds the money, supported networks.
9. **Two closing cards** side by side: "Open the app" (dark pill button) and "Read how it's built" (light pill button linking to the docs or README), then a dark footer band.

### Motion (all respect `prefers-reduced-motion`)
- Cards and headings **fade and rise** (about 16 to 24px, 500 to 600ms ease-out) when scrolled into view, staggered left to right by about 80 to 120ms.
- Story timeline cards slide in from alternating sides.
- Hero headline lines reveal in sequence on load (short stagger).
- Underline under the amber headline line draws in from the left once.
- Mini-diagram lines animate with dashed stroke offset; checklist items tick in one by one; amounts in the hero preview may count up once.
- Buttons: subtle press (scale 0.98) and a 150 to 200ms colour transition. Nav links: smooth highlight movement.
- Use CSS and IntersectionObserver or the lightest tool already in the repo. Do not add a heavy animation library unless one is already installed.

### Shared tokens and components (do these before the landing page)
- Radius scale: 12 (inputs), 20, 28 to 32 (cards), full (pills, buttons, chips).
- Buttons: primary dark pill, secondary light pill, white pill (on dark), text link with arrow.
- Chips/badges: pill, mono uppercase for status.
- Cards: light and dark variants with the border, shadow and gradient wash described above.
- Inputs: rounded, 1px border, clear focus ring from tokens.
- Stat tile: mono label, large amount.
- Section wrapper with eyebrow, heading and reveal animation.

## 2. Scope of this task
Do this phase only:
1. Fonts and tokens (new type scale, radius, shadows, motion tokens).
2. Shared components listed above.
3. The full landing page described above.
4. Apply the new nav pill, fonts, buttons, cards and inputs to the **auth and onboarding pages** with minimal layout change.
Do **not** redesign the app pages (dashboard, invoices, payment links, checkout) in this phase. After this phase I will review and then ask for those, in this order: public checkout and pay pages, dashboard, invoices, payment links, the rest.

## 3. Deliverables and report
- Working landing page at `/` with all sections, responsive at 375, 768 and 1280 widths.
- Short summary: files changed, new tokens added, any existing colour left untouched confirmation, how to swap the hero image, and lint/typecheck/test results.
- A list of anything in the design you could not reproduce, and why.
- Do not commit or push.