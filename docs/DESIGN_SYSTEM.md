# Tidewire: Design System, Sitemap & Page Specs

> **No UI reference was attached to the brief.** This system is the default. When a reference arrives, update **only** `apps/web/app/tokens.css` (colors, radius, fonts) and record what changed in PROGRESS_LOG. Components consume tokens, never raw hex, so a reskin is a one-file change.

---

## 1. Visual direction

**"Quiet ledger, deep water."** Tidewire is about money moving across borders like a tide. The interface should feel like a premium private-banking statement, not a crypto dashboard: generous white space, warm neutral paper tones, one confident deep sea-green brand color (trust and money), and a rare amber "signal" accent used only for highlights and the brand mark (the wire's signal light). Numbers are the hero: large, tabular, perfectly aligned.

Avoid: neon, gradients on functional UI, glassmorphism, coin icons, rocket emojis, dark-mode-by-default "trading" aesthetics, decorative animation.

> **Reskin phase 1 (founder brief, `docs/TIDEWIRE_RESKIN_PROMPT.md`, 26 Nov 2026) supersedes parts of §2 and §3 below.** Colours are unchanged. New: **Inter Tight** (400, 500, 600) replaces Geist and Instrument Serif; **IBM Plex Mono** (400, 500) replaces Geist Mono and is for eyebrow labels, hashes and status chips; money amounts are Inter Tight 600 (table-size amounts 500) with tabular numerals. Radius scale: 12 inputs, 20 / 28 / 32 cards, full for buttons, chips and the nav. Buttons are pills (`--radius-button`). The landing page and the auth pages may use the frosted nav pill, the hero photo overlay, soft card washes and gradient icon tiles, all defined in `app/landing.css` from tokens; **functional UI (tables, forms, the app shell) stays flat**. Motion is limited to fade-and-rise reveals, the hero load sequence, looping mini-diagrams and button presses, all off under `prefers-reduced-motion`. The sizes and families in the tables below are the pre-reskin values; `app/tokens.css` is the source of truth.
>
> **Reskin phase 2 (the signed-in app and the public payment pages).** The shell is flat: a white sidebar (logo, organization switcher, nav with the current item as a light pill) and a top bar (organization / section, **wallet chip**, user menu); on a phone the sidebar becomes a **bottom tab bar** (Overview, Payments, Invoices, Links) plus a **More** bottom sheet. The wallet chip lists ONE merged wallet list (QIE Wallet first), shows the shortened address with a "QIE Mainnet" badge, and a global **wrong-network banner** with "Switch network" appears under the top bar when the connected wallet is on another chain. Shared patterns: `StatTile` (mono label, big tight amount, helper), `AddressDisplay` (short mono address or transaction hash with copy and an explorer link; `full` for token addresses), the one **status chip** map (`status-badge.tsx`: every status has a label AND an icon, tones pass AA, a test computes it), `ConfirmationPanel` (rows plus "n of m checks passed", every check computed from real values in `lib/checkout/checks.ts`), tables that become **stacked cards on phones** (`Td label` / `Td primary`, no sideways scroll), the page header pattern (mono eyebrow, title, helper line, primary action), calm empty and error states (no illustration, error id shown), toasts at the top on phones and bottom right from `sm` up, the 404 and 500 pages (`StatusPage`) and the sign-up **step indicator**. Print rules for the receipt are in `app/app-ui.css`. Money amounts are formatted in the UI only; there is no token selector on payment forms (payments are in QUSDC; paying with QIE exists only as the checkout swap).

---

## 2. Tokens (`apps/web/app/tokens.css`)

```css
:root {
  /* Brand */
  --color-brand-50:  #EEF6F2;
  --color-brand-100: #D6EBE1;
  --color-brand-200: #AED6C3;
  --color-brand-500: #1F7A5C;
  --color-brand-600: #17664C;   /* primary buttons, links */
  --color-brand-700: #10523D;   /* hover */
  --color-brand-900: #0A2E23;   /* sidebar bg (dark surface) */
  --color-accent-400: #E8A04A;  /* signal amber: brand mark, highlights, chart series 2 */
  --color-accent-50:  #FDF5EA;

  /* Neutrals (warm stone) */
  --color-bg:          #FAF9F6;  /* app background */
  --color-surface:     #FFFFFF;  /* cards, tables */
  --color-surface-2:   #F4F2EE;  /* subtle fills, table header, inputs disabled */
  --color-border:      #E6E2DA;
  --color-border-strong:#D3CEC4;
  --color-text:        #1C1A17;  /* primary text */
  --color-text-muted:  #6B665E;
  --color-text-subtle: #8F897F;
  --color-text-inverse:#FFFFFF;

  /* Semantic */
  --color-success-600: #15803D; --color-success-50: #ECFDF3;
  --color-warning-600: #B45309; --color-warning-50: #FFF7E6;
  --color-danger-600:  #B42318; --color-danger-50:  #FEF3F2;
  --color-info-600:    #1D4ED8; --color-info-50:    #EFF4FF;
  --color-focus:       #1F7A5C;

  /* Typography */
  --font-sans: "Geist", ui-sans-serif, system-ui, sans-serif;
  --font-mono: "Geist Mono", ui-monospace, monospace;      /* amounts, refs, hashes */
  --font-display: "Instrument Serif", Georgia, serif;     /* marketing headlines only */

  /* Radius */
  --radius-xs: 4px; --radius-sm: 6px; --radius-md: 10px; --radius-lg: 14px; --radius-xl: 20px; --radius-full: 9999px;

  /* Shadows (soft, warm) */
  --shadow-xs: 0 1px 2px rgba(28,26,23,.05);
  --shadow-sm: 0 1px 3px rgba(28,26,23,.08), 0 1px 2px rgba(28,26,23,.04);
  --shadow-md: 0 6px 16px -4px rgba(28,26,23,.10), 0 2px 4px rgba(28,26,23,.04);
  --shadow-lg: 0 18px 40px -12px rgba(28,26,23,.18);

  /* Layout */
  --sidebar-w: 248px; --header-h: 64px; --content-max: 1200px;
  --control-h-sm: 32px; --control-h-md: 40px; --control-h-lg: 48px;
}
.dark { /* H1: optional dark mode; define the same variables */ }
```

Load fonts with `next/font` (`geist` package for Geist/Geist Mono; `next/font/google` for Instrument Serif).

### Type scale

| Token | Size/Line | Weight | Use |
|---|---|---|---|
| `display` | 56/60 (mobile 40/44), Instrument Serif | 400 | Landing hero only |
| `h1` | 28/36 | 600 | Page titles |
| `h2` | 20/28 | 600 | Section titles, card titles |
| `h3` | 16/24 | 600 | Sub-sections |
| `body` | 14/22 | 400 | Default UI text |
| `body-lg` | 16/26 | 400 | Marketing, public checkout |
| `caption` | 12/16 | 500 | Labels, table headers (uppercase +0.04em tracking) |
| `amount-xl` | 36/40 Geist Mono | 500 | Balance hero |
| `amount-lg` | 24/32 Geist Mono | 500 | Stat cards, checkout total |
| `amount` | 14/22 Geist Mono | 500 | Table amounts, right-aligned |

All numbers use `font-variant-numeric: tabular-nums`.

### Spacing
4-pt scale: 0, 2, 4, 8, 12, 16, 20, 24, 32, 40, 48, 64, 80. Card padding 24 (mobile 16). Page gutter 32 (mobile 16). Section gap 32.

### Status colors (single source: `components/app/status-badge.tsx`)

| Status | Badge | Label |
|---|---|---|
| DRAFT | neutral | Draft |
| PENDING_APPROVAL | warning | Needs approval |
| AWAITING_FUNDING | info | Awaiting payment |
| SETTLING | info + pulse dot | Confirming on QIE |
| SETTLED_ON_CHAIN | success-outline | Confirmed on QIE |
| PAYOUT_PROCESSING | info | Bank payout processing |
| COMPLETED | success | Completed |
| FAILED | danger | Failed |
| CANCELLED / EXPIRED | neutral | Cancelled / Expired |
| REFUNDED | neutral | Refunded |
| UNDER_REVIEW | warning | Under review |
| Invoice: SENT / VIEWED / PARTIALLY_PAID / PAID / OVERDUE | info / info / warning / success / danger | PARTIALLY_PAID is reserved for H1 and never shown in H0 |

Badges always include text (never color alone).

---

## 3. Components (shadcn/ui primitives restyled; all in `apps/web/components`)

**Primitives (`ui/`):** Button (primary, secondary, ghost, destructive, link; sizes sm/md/lg; loading state keeps width), Input, MoneyInput (right-aligned mono, "USD" suffix, `parseAmount` validation on blur, never a `type=number`), Textarea, Select, Combobox (recipient/customer search with "+ Add new"), Checkbox, Switch, RadioGroup, DatePicker, Dialog, Sheet (mobile drawers + detail drawer), DropdownMenu, Tabs, Tooltip, Toast (sonner), Skeleton, Badge, Avatar, Card, Table (sticky header, row hover, right-aligned numeric columns, keyboard row focus), Pagination (cursor "Load more"), EmptyState, ErrorState, CopyButton, QRCode.

**App components (`app/`):**
- `AppShell`: sidebar (brand-900 bg, inverse text, active item = brand-600 pill), top header (org switcher, search ⌘K, notifications bell, user menu), content max 1200.
- `StatCard`: caption label, amount-lg, delta vs previous period, optional sparkline.
- `BalanceCard`: amount-xl total, per-wallet breakdown, "Add funds" and "Send" buttons.
- `AmountDisplay`: formats units, a muted token suffix, optional sign coloring (+ green for IN).
- `FeeBreakdown`: rows (Amount, Tidewire fee (0.50%), Recipient receives / You'll pay, Estimated network fee) with a divider and a bold total. Used on **every** confirmation.
- `PaymentTimeline`: vertical steps from PaymentEvent (Created → Approved → Submitted → Confirmed on QIE → Completed) with timestamps; the current step is animated with a subtle pulse only.
- `TxLink`: "View on QIE Explorer" + shortened hash `0x1234…abcd` + copy.
- `WalletConnectButton`: QIE Wallet first, then other injected wallets; states: not installed (link to qiewallet.me), wrong network (Switch button), connected (short address + network dot).
- `CsvDropzone`, `BatchPreviewTable` (row errors inline in red under the cell).
- `InvoiceEditor`: two-column on desktop (form left, live paper preview right), stacked on mobile.
- `InvoicePaper`: the printable/public invoice look (also mirrored in the PDF).
- `CheckoutCard`: the public payment card.
- `NotificationList`, `ActivityFeed`, `RoleBadge`, `OrgSwitcher`, `CommandMenu`.

**Charts (Recharts):** area for 30-day volume (IN = brand-500 at 20% fill, OUT = accent-400 line), bars for monthly reports. Grid lines `--color-border`, no chart borders, tooltips use `--shadow-md`.

**Motion:** 150ms ease-out for hovers/menus, 200ms for dialogs; respect `prefers-reduced-motion`. No page-transition animations.

**Accessibility:** focus ring `2px var(--color-focus)` with 2px offset on everything interactive; minimum 44×44 touch targets on public pages; every form field has a visible label; error text is linked with `aria-describedby`; live status uses `aria-live="polite"`; contrast ≥ 4.5:1 (check brand-600 on white = AA pass; amber is never used for text on white).

**Copy voice:** short, plain, calm. "Payment sent. We're confirming it on QIE. This usually takes a few seconds." Not "Tx broadcasted 🚀".

### Hover and focus (reskin phase 3)

**Three rules for every effect below.** (1) Every hover rule lives inside `@media (hover: hover)` (Tailwind's `hover:` variant already does this; hand-written CSS wraps it), so a phone never keeps a "stuck" hover after a tap. (2) Every hover has a matching `:focus-visible` style, so keyboard users get the same feedback; a card uses `:has(:focus-visible)` (a control inside it has keyboard focus), so a mouse click on its button does not hold the lift. (3) Under `prefers-reduced-motion: reduce` nothing moves: the lift, the icon scale and the arrow nudge are removed, while colour, shadow and edge changes stay. The values come from tokens (`--motion-fast` 150ms, `--motion-base` 200ms, `--motion-hover` 220ms, `--hover-lift` -3px, `--hover-tile-scale` 1.06, `--hover-nudge` 3px, `--shadow-lift`, `--shadow-lift-dark`, `--shadow-pill-lift`), all in `tokens.css`. Movement uses the `translate` and `scale` properties, so it composes with the scroll reveal's `transform` instead of fighting it.

| Element | Hover and keyboard focus | Duration | Where |
|---|---|---|---|
| Nav link (landing pill) | A light pill (brand-900 at 7%) fades in behind the text. The current-section pill (10%, sliding) is unchanged | 150ms opacity | `.tw-nav-link::before` |
| Hamburger and menu links | Light background (brand-900 at 7% / `surface-2`) | 150ms | `.tw-burger`, `.tw-menu-link` |
| Arrow text link ("See how it works ↓") | Text goes from 85% white to full white, the underline brightens, the arrow moves 3px in the direction it points (`--nudge`, default `0 3px` for a down arrow) | 200ms | `.tw-arrow-link` |
| Cards: problem, solution, feature, built-for, closing, story (`.tw-lift`) | Up 3px, shadow `--shadow-lift` (dark cards `--shadow-lift-dark`), edge tinted (brand-500 at 30% on light cards, brand-200 at 30% on dark), the icon tile scales to 1.06 | 220ms ease-out (translate, shadow, edge) | `.tw-lift` in `landing.css` |
| White pill on a dark surface | Up 2px, `--shadow-pill-lift`, background brand-50. Pressing still scales to 0.98 | 150ms | `buttonClass` variant `white` |
| Primary button | Background brand-600 to brand-700 (darker) | 150ms | `buttonClass` |
| Dark button | Background brand-900 to brand-950 | 150ms | `buttonClass` |
| Secondary button | Fill white to `surface-2` (slightly darker) | 150ms | `buttonClass` |
| FAQ row | `surface-2` tint at 70% on the row. The + turning 45 degrees into an x when the row is open is the open state, not a hover | 150ms tint, 200ms turn | `.tw-faq` |
| Footer link | Soft (brand-100) to full white; a 1px underline slides in from the left | 200ms | `.tw-foot-link` (focus ring is white on the dark band) |
| Sidebar item (app) | Light `surface-2` pill; the current item keeps its brand-50 pill | 150ms | `SideLink` |
| Table row (app) | `surface-2` at 60% tint; also while a control inside the row has keyboard focus | 150ms | `Tr` |
| Stat tile, app card | Border colour `border` to `border-strong` only. No lift, no shadow change | 150ms | `StatTile`, `Card` default |

Not in the list does not lift: the hero preview cards, the fee cards and the "Built on QIE" cards. The auth and app cards (`tw-card` without `tw-lift`) do not lift either.

---

## 4. Sitemap

```
PUBLIC (marketing layout: top nav, footer w/ non-custodial disclaimer)
/                       Landing
/pricing                Pricing (fees, transparent)
/about                  About (the Tidewire story, team)
/contact                Contact form (stored + emailed)
/legal/terms, /legal/privacy
Built so far (reskin phase 3, static, linked from the footer; the terms and privacy drafts live at /terms and /privacy):
/docs                   How it's built (architecture and payment truth, from the docs and the code only)
/evidence               Evidence log (the mainnet router and live payments, from docs/MAINNET_LIVE_TEST.md)
/security               Security (non-custodial, what the contract and the owner can do, #report)
/privacy, /terms        Short plain-language drafts ("Draft for the QIE Hackathon 3.0 release; not legal advice.")

AUTH (centered card layout)
/login  /register  /verify-email  /forgot-password  /reset-password
/two-factor            2FA challenge
/invite/[token]        Accept invitation
/onboarding            Create org → connect receiving wallet → done

PUBLIC TRANSACTIONAL (minimal layout, org-branded, mobile-first)
/i/[publicId]          Invoice view + pay
/p/[slug]              Payment link checkout
/r/[paymentId]         Receipt
/v/[token]             Recipient wallet verification

INDIVIDUAL (/home, mobile shell with bottom nav; see ACCOUNT_TYPES.md §3)
/home                  Wallet home (balance card, Send/Bills/Add cash/Receive, recent activity)
/home/send  /home/receive  /home/add-cash  /home/swap  /home/activity  /home/activity/[id]
/home/services  /home/cards (Coming soon)  /home/profile

APP (/app, AppShell; Business and Global accounts)
/app                   Overview dashboard
/app/payments          Payments & transactions (tabs: All · Incoming · Outgoing)
/app/payments/new      Send payment
/app/payments/[id]     Payment details
/app/batches           Batch payouts list
/app/batches/new       Upload → validate → review → sign
/app/batches/[id]      Batch details
/app/recipients        Recipients
/app/recipients/[id]   Recipient details
/app/invoices          Invoices
/app/invoices/new      Create invoice
/app/invoices/[id]     Invoice details
/app/invoices/[id]/edit
/app/customers         Customers (also reachable inside invoices)
/app/links             Payment links
/app/links/new
/app/links/[id]
/app/treasury          Treasury & wallets
/app/reports           Reports & analytics
/app/team              Team, invitations, approval policy
/app/notifications     Notifications
/app/settings          Organization settings (general, invoicing defaults)
/app/settings/security Personal security (password, 2FA, sessions)
/app/settings/verification  Business verification (H1 placeholder: "Coming soon", explains why)

ADMIN (/admin, separate shell, red "ADMIN" chip in header)
/admin                 Overview
/admin/orgs  /admin/orgs/[id]
/admin/users
/admin/payments        All payments, filter by status
/admin/failed          Failed & under-review queue
/admin/compliance      H1 placeholder
/admin/providers       Provider status (onchain_wallet + RPC health)
/admin/audit           Audit log
/admin/health          System health
```

---

## 5. Page specs

Every app page has: **Loading** = skeletons matching the final layout (no spinners on full pages); **Error** = `ErrorState` with retry and `requestId`; **Responsive** = sidebar collapses into a Sheet below 1024px, and tables become stacked cards below 640px unless noted.

| Page | Purpose | Layout & components | Data | Actions | Empty state |
|---|---|---|---|---|---|
| **Landing** | Explain the product, convert to signup | Hero (display serif headline "Get paid across borders. Pay your team the same day."; subcopy; CTA "Start free" + "See how it works"); 3-step "how it works" (Invoice → Client pays → Funds in your wallet); feature grid (Invoices, Payment links, Payouts, Batch, Receipts, Team approvals); fee transparency strip; "Built on QIE" section; FAQ; footer | static + `/public/config` for network | Sign up, Login | n/a |
| **Pricing** | Transparent fees | Fee table from config (collection %, payout %, no monthly fee in H0), worked example ("Invoice $1,000 → you receive $995.00"), FAQ | config | Sign up | |
| **About / Contact** | Trust | Story, principles, contact form (name, email, company, message) | | Submit | |
| **Register / Login / Reset / Verify** | Access | Centered card 400px, logo, fields, password rules shown inline, "Verify your email" screen with resend (60s cooldown). Login and register show **"Continue with QIE Wallet"** as the first wallet option (above MetaMask): a real login method (SIWE-style signed message), not just a wallet connection | | | |
| **Onboarding** | Get to first value | 3-step progress: Business details → **"Your Tidewire wallet is ready"** (the built-in wallet is the default receiving wallet; the secondary link "Use my own wallet instead" opens WalletConnectButton + sign message, per ACCOUNT_TYPES.md §2 and §4) → "You're ready" with 3 quick actions | | Use my own wallet instead (secondary) | |
| **Overview** | At-a-glance health | Row 1: BalanceCard (2/3) + Quick actions card (1/3: Send payment, Create invoice, Payment link, Add recipient, Batch payout). Row 2: 4 StatCards (Collected 30d, Paid out 30d, Pending, Failed). Row 3: Volume chart (2/3) + Outstanding invoices list (1/3). Row 4: Recent activity table (8 rows) | `/dashboard/summary`, `/wallets`, `/payments?limit=8` | quick actions, row → details | New org: a checklist card (connect wallet, add recipient, create first invoice) replaces rows 2–4 |
| **Payments** | All money movement | Tabs All/Incoming/Outgoing, filter bar (status multi-select, date range, search by name/ref/hash), table: Date · Counterparty · Type · Status · Amount (signed, right) · ⋯ ; row click opens the detail **Sheet** | `/payments` | Export CSV, New payment | "No payments yet" + buttons |
| **Send payment** | Single payout | Stepper in one card (max 560px): 1 Recipient (Combobox + Add new inline) → 2 Amount (MoneyInput, description) → 3 Review (FeeBreakdown, recipient card w/ verified badge, warning if unverified or first payment to this wallet) → 4 Sign (WalletConnectButton, Approve → Send with per-step status) → Success (timeline live) | quote, create, tx-params | Back, Submit for approval (if threshold), Sign | |
| **Payment details** | Truth for one payment | Header (amount-lg, status badge, counterparty), PaymentTimeline, detail list (Ref, Transaction ID + TxLink, Network, Token, Fee, Net, Created by, Approved by), linked invoice/link/batch, Receipt PDF button | `/payments/{id}` (poll 3s while SETTLING) | Approve/Reject (if pending & permitted), Cancel, Download receipt | |
| **Recipients** | Address book | Search + filters (type, country, verified), table: Name (avatar initials) · Country · Wallet (short, copy) · Verified · Total paid · Last paid | `/recipients` | Add recipient (Dialog), Import via batch | "Add the people you pay" |
| **Recipient details** | History & trust | Profile card, verification status + "Request verification", payments table | | Edit, Archive, Pay | |
| **Invoices** | Receivables | Summary strip (Outstanding, Overdue, Paid 30d), status tabs, table: Number · Customer · Issue · Due · Status · Amount | `/invoices` | Create invoice | "Create your first invoice" + illustration-free card |
| **Create/Edit invoice** | Compose | InvoiceEditor: customer (combobox + inline new), dates, line items (description, qty, unit price, amount auto), discount, tax %, notes; live InvoicePaper preview; sticky footer: Save draft · Preview · Send | | Save, Send (Dialog with email message) | |
| **Invoice details** | Track & collect | InvoicePaper (left), right rail: status, amount due, public link (copy/QR/share), timeline (sent, viewed, payments), payments list | | Send/Resend, Copy link, Download PDF, Duplicate, Cancel, Create payment link | |
| **Payment links** | Shareable checkout | Table: Title · Amount · Type (single/reusable) · Expires · Status · Payments; create via `/app/links/new` (single card form w/ live checkout preview) | `/links` | Copy, QR, Disable | "Get paid with a link" |
| **Public invoice /i/** | Payer pays | Org logo/name, InvoicePaper (responsive), sticky bottom (mobile)/right card (desktop) CheckoutCard: amount due, FeeBreakdown (merchant receives), WalletConnectButton → Approve → Pay → live status → receipt link. "Paying with QUSDC on QIE" with help popover (how to get QUSDC/QIE). The payer always pays the **full outstanding amount** (no partial amount field). From M8b, a "Pay with QIE" option for small amounts, which states the per-swap limit (about $130–140) and suggests paying in QUSDC for larger amounts | public invoice, intent, status poll | Pay, Download PDF | Paid → success state with receipt; Cancelled/expired → clear message |
| **Public link /p/** | Payer pays | Centered CheckoutCard (480px), title, description, amount-lg, same flow | | | Expired/disabled/paid states |
| **Receipt /r/** | Proof | Paper-style receipt: from/to, amount, fee, date, Transaction ID + explorer link, "Verified on QIE" stamp | | Download PDF, Print | |
| **Batches** | Bulk payouts | List table; new flow: Dropzone (+ template download) → validation table with error count banner, toggle "show only errors" → summary (rows, total, fee, sender pays) → approval (if needed) → sign (Approve total → Send batch) → live per-row status | validate, create, tx-params | Fix by re-uploading, Remove invalid rows, Submit | |
| **Treasury** | Funds & wallets | Wallet cards (label, address, QUSDC, QIE network-fee balance, receiving badge), deposit panel (QR + address + network warning "Only send QUSDC on QIE Mainnet"), "Get QUSDC" (QIEDEX link) and "Get QIE for network fees", fiat section with **Coming soon** (no fake numbers) | `/treasury` | Add wallet (connect + sign), Set receiving | |
| **Reports** | Finance view | Range picker, totals (in, out, fees), monthly bar chart, top customers, top recipients, export buttons | `/reports/summary` | Export CSV | |
| **Team** | People & controls | Members table (name, email, role select, 2FA status), pending invites, approval policy card (threshold MoneyInput + "Require 2FA for all members" switch), activity log | | Invite, Change role, Remove, Save policy | |
| **Notifications** | Inbox | Grouped by day, unread dot, filter (All, Payments, Invoices, Security) | | Mark all read | "You're all caught up" |
| **Settings / Security** | Configure | Settings: org name, country, logo, invoice prefix and defaults. Security: change password, 2FA setup (QR + verify code + backup codes), active sessions with revoke | | | |
| **Business verification** | Explain KYB | Status card "Coming soon", explanation of why KYB will be required for fiat payouts | | Join waitlist | |
| **Admin overview** | Ops | Stat cards (orgs, active orgs 30d, volume, failure rate), indexer lag card (red if > 50 blocks), recent failures | `/admin/*` | | |
| **Admin failed** | Investigate | Table of FAILED + UNDER_REVIEW with reason codes, detail sheet with raw chain event JSON | | Resolve (audited, reason required) | |
| **Admin health** | System | DB, each RPC (latency, head), indexer, queue depth | | | |