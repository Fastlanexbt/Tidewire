# Tidewire: Hackathon Scope

> Founder decisions, 25 Nov 2026. **This file wins over every other doc on what gets built for the hackathon.** The other specs stay as the long-term design; anything marked **after hackathon** below keeps its spec but is **not built now**, and no screen may promise it (CLAUDE.md rules 11 and 22).

## 1. What we are building

Tidewire on **QIE Mainnet (chain 1990, real QUSDC)** with small real amounts, for two kinds of account: **Business** and **Individual**. People sign up with an email, then **connect a wallet they already own**: **QIE Wallet first, or MetaMask**. Or they use **"Continue with QIE Wallet"** (signed-message login). Tidewire is non-custodial: it never holds keys or funds.

## 2. CORE: 15 pages (all must work end to end on mainnet)

| # | Area | Route | Notes |
|---|---|---|---|
| 1 | Public | `/` Landing | Honest copy; "Get QIE Wallet" link; no promise of a built-in wallet |
| 2 | Auth | `/register` | The same **email-code** screen as `/login` (email, then a 6-digit code); a new address then gets one short step at `/start` ("How will you use Tidewire?": Individual or Business, name, business name, an editable @handle for Individuals). No password, and the wallet step is no longer required (Home offers "Connect a wallet") |
| 3 | Auth | `/login` | Email code, plus **"Continue with QIE Wallet"**; a small "Use password instead" link (`/login/password`) keeps older password accounts working |
| 4 | Auth | `/verify-email` | Email verification is required. Dev emails go to the console; production uses Resend |
| 5 | Public payments | `/i/[publicId]` | Invoice view and **pay** (includes Pay with QIE, see §4) |
| 6 | Public payments | `/p/[slug]` | Payment link checkout |
| 7 | Public payments | `/r/[paymentId]` | Receipt |
| 8 | Business | `/app` | Dashboard: balances + recent payments |
| 9 | Business | `/app/payments` | List with a **detail drawer** (no separate detail page) |
| 10 | Business | `/app/payments/new` | Send a single payment |
| 11 | Business | `/app/batches` | **One flow** on one page: upload, validate, review, sign |
| 12 | Business | `/app/recipients` | Recipients (add, edit, archive) |
| 13 | Business | `/app/invoices` | List |
| 14 | Business | `/app/invoices/new` | Create invoice; the customer is entered **inline** (no Customers page) |
| 15 | Business | `/app/links` | List **and** create (create in a dialog/panel on the same page) |

Supporting pages that the 15 need to function but that are not separate product features: `/forgot-password`, `/reset-password`, `/continue` (post-login router), `/start` (the one-step setup for a new address), `/login/password`, `/onboarding` (an optional "Connect your wallet" checklist; nothing forces it). They exist already (M3) and stay.

## 3. STRETCH: only after all 15 CORE pages are done, in this order

1. `/home`: Individual home (balance, **Send** and **Receive**). Milestone **M5b**.
2. `/home/swap`: swap through QIEDEX.
3. Individual activity page. **Built at `/app/history`** (founder request, 29 Nov 2026; it replaces the earlier `/home/activity` name): tabs All / Sent / Received / Requests, 20 per page with "Load more", reads the person's own organization only. The Individual navigation is Home and History.

## 4. Also in scope (not pages)

- **Pay with QIE** at checkout through **QIEDEX** (M8b): the payer pays in QIE, the payee receives QUSDC.
- **QIE ID adapter** (`resolveName` / `reverseLookup` / `getPassStatus`): built in M3, returns `null` / `'unknown'` until QIE's resolver is available; **@handle is the fallback**.
- **QIE Oracle fee estimate** (display only, never used for money math).
- **Mainnet deploy and verification** of the router (M15; the founder runs the deploy in their own shell).

## 5. POST-HACKATHON (specs kept, **after hackathon**, not built)

| Item | Where the spec lives |
|---|---|
| **Embedded (built-in) wallet**, **gas drip**, dev-only test wallet | `EMBEDDED_WALLET_RESEARCH.md`, ACCOUNT_TYPES §7b, ADR-005, SECURITY T14 |
| Global accounts | ACCOUNT_TYPES |
| Admin UI (`/admin/*`) | DESIGN_SYSTEM §5 |
| Team, roles and approvals UI (`/app/team`, `/invite/[token]`) | DESIGN_SYSTEM, API_SPECIFICATION |
| 2FA (`/two-factor`) | SECURITY_AND_COMPLIANCE |
| Notifications page | DESIGN_SYSTEM |
| Reports | DESIGN_SYSTEM |
| Treasury page | DESIGN_SYSTEM |
| Customers page | DESIGN_SYSTEM (customers exist **inline** in the invoice form) |
| Recipient verification (`/v/[token]`) | API_SPECIFICATION |
| Services, Cards, Bills, Add cash | ACCOUNT_TYPES |
| Payment detail page and batch detail page (`/app/payments/[id]`, `/app/batches/[id]`, and the other `[id]` pages) | DESIGN_SYSTEM (the drawer replaces them) |
| Pricing, About, Contact, legal pages | DESIGN_SYSTEM |
| Settings and business verification (`/app/settings/*`) | DESIGN_SYSTEM |

The **backend and data model** for these may exist already (for example the `EMBEDDED` wallet kind, memberships and roles in the schema). That is fine: keeping a column is cheap, **building or advertising the feature is not allowed**.

## 6. What changed in M3 because of these decisions

- The onboarding wallet step is **"Connect your wallet"**: QIE Wallet first, MetaMask second, a clear **"Get QIE Wallet"** link if no wallet is installed, and "Skip for now". No text promises a built-in or server-made wallet (`apps/web/test/scope.test.ts` fails the build if one appears). **Founder decision, 29 Nov 2026:** a person with no wallet may also choose **"Create a wallet for me"** (or **"Import with recovery phrase"**): a wallet created IN THEIR OWN BROWSER (12 words, encrypted on the device with a passcode and Web Crypto, listed as "Tidewire Wallet"); the server only learns the public address (`apps/web/lib/wallet/local/`). The Business account also has a Swap page (`/app/swap`) and QIE/QUSDC swaps work in both directions through QIEDEX.
- Embedded wallet, gas drip and the dev-only test wallet are deferred. `EMBEDDED_WALLET_RESEARCH.md` is **kept** for later. The boot guard that forbids `DEV_TEST_WALLET_ENABLED=true` in production stays as a safety net.
- **Production domain undecided:** `APP_URL` is the only source of absolute URLs (email links, SIWE domain, problem+json `type`). Domains named in the docs (for example `tidewire.app`) are placeholders for `APP_URL`.

## 7. Rule of thumb for any new idea

If it is not in §2, §3 or §4, it is **after hackathon**. Ask the founder before building it.
