# Tidewire: Product Requirements

> v1.0 · Owner: Godwin (founder) · Implementer: Claude Code (VS Code)
> Read this first, then `IMPLEMENTATION_ROADMAP.md` and `CLAUDE_CODE_PROMPTS.md`.

---

## 1. Name and identity

**Name: Tidewire.** A *tide* moves across every shore at once; a *wire* is the oldest word in business for sending money ("wire the funds"). Tidewire is a global name with no tie to any single country: money that moves across borders as naturally as the tide.

- **Tagline:** One platform. Borderless payments. Built on QIE.
- **Descriptor line (under the logo on marketing pages):** Invoice global clients and pay your team anywhere, in digital dollars on QIE.
- **Category:** Cross-border business payments.
- **Hackathon track:** **Commerce & Real World** (invoicing, merchant payments). See §11a for the reasoning.
- **Name check (founder):** no company called "Tidewire" turned up in a web search, but **Tide** (a UK SME bank) and **Tidal Commerce** (a US B2B payments processor) exist in fintech. Before buying anything, run a trademark search in your launch markets and check `tidewire.app` / `tidewire.io` / `gettidewire.com` and the `@tidewire` / `@tidewirepay` handles. Logo and wordmark should avoid Tide's visual style.

---

## 2. One-sentence pitch

**Tidewire is a borderless payments platform for individuals, businesses and global teams.** Send, receive, invoice and pay anyone in the world in digital dollars (QUSDC): sign in with QIE Wallet, pay people by name (@handle today, QIE ID names as soon as QIE's resolver is available), and pay in QIE while the other side receives dollars, all settled in seconds on QIE Mainnet.

**The problem we're solving:** freelancers, remote teams and growing companies lose days and a painful share of every payment to bank wires, hidden FX markups and middlemen when money crosses borders. Tidewire combines the speed and low cost of stablecoins with the simplicity of a normal payments app, and is building toward licensed banking partners so users can cash out to local bank accounts. Get paid or pay contractors anywhere, without high fees, hidden markups or paperwork chaos.

---

## 3. Product horizons

The master brief describes a full company. The architecture is designed for all of it, but the build happens in horizons so that each one is complete and works before the next begins.

| Horizon | What ships | Money movement |
|---|---|---|
| **H0: MVP** (this build) | Auth, orgs, dashboard, recipients, invoices, payment links, public checkout, single and batch payouts, transactions, receipts, reports, notifications, 2FA, team roles, approvals, read-only admin | **QUSDC on QIE Mainnet only**, non-custodial (users sign from their own wallets) |
| **H1: Growth** | KYB via a licensed provider, spending limits, API keys + webhooks for customers, recurring invoices, full admin and compliance queues | Still non-custodial QUSDC; first fiat off-ramp partner in **sandbox** |
| **H2: Licensed fiat** | Bank payouts, fiat balances, FX quotes, treasury | Only through a licensed provider under contract, after legal sign-off |

Everything in H1 and H2 has a place in the schema and the provider interface, so nothing gets rewritten later. **No H2 feature is ever faked in the UI.** Features that aren't live show "Coming soon".

---

## 3a. Account types (founder decision; full spec in ACCOUNT_TYPES.md)

Signup offers three account types, in this order: **Individual** (send, receive and hold digital dollars, with a mobile wallet-style home), **Business** (invoices, links, payouts, team) and **Global** (multi-country business: one group with several country entities). Every user gets a **built-in wallet by default** and can **also connect their own** QIE Wallet or MetaMask. Fiat features on the individual home (Bills, card top-up, Cards) are shown as "Coming soon", never faked.

## 4. The wedge: who we serve first

> **Small digital-service businesses (agencies, studios, dev shops, and freelancers with subcontractors) that invoice clients abroad and pay contractors in several countries.**

1. **They have the problem on both sides.** Money comes in through invoices and payment links, and goes out through payouts. One customer creates both inbound and outbound volume.
2. **They already accept dollar stablecoins** more readily than traditional importers do.
3. **They get value on day one without fiat rails.** A QUSDC payout to a contractor's wallet is a complete payment.
4. **The founder can reach them directly** through developer, freelancer and Web3 builder networks in Nigeria and beyond.

Secondary users: **payers** (the client opening a link) and **payees** (the contractor receiving a payout). Neither needs an account; each needs only a wallet.

---

## 5. Why this can be a fundable company

A pre-seed investor or ecosystem fund writing a ~$200k cheque needs evidence, not features. The product is built to produce that evidence automatically.

| Evidence | How the product generates it | Where it's measured |
|---|---|---|
| Repeat business usage | Orgs sending ≥2 invoices or payouts per month | Admin → Analytics |
| Real money moving | QUSDC volume through `TidewireRouter` | On-chain events (publicly verifiable) |
| Revenue | Fee in basis points collected on-chain to the treasury | `PaymentSettled.fee`, `PayoutSettled.fee` |
| Retention | Active orgs in month N+1 ÷ active orgs in month N | Analytics |
| Path to fiat | Signed LOI or sandbox integration with a licensed off-ramp | Partner docs |

**Revenue model (always shown before signing):**
1. **Collection fee** on invoices and payment links: default **0.50%**, deducted from what the merchant receives. Contract hard cap: **1.00%**.
2. **Payout fee:** default **0%** at launch to drive adoption; can be raised up to the cap.
3. **Pro plan** (H1): more seats, approvals, advanced reports, API access.
4. **Off-ramp/FX margin** (H2 only, where legal, always disclosed).

---

## 6. Product principles, made testable

| Principle | Testable rule |
|---|---|
| Simplicity | A new user can create and share a payment link in under 60 seconds without help text. |
| Transparency | Every confirmation screen shows the amount, the fee as its own line, what the other side receives, the network and the token. |
| Reliability | UI status is always derived from server-verified chain state, never from a frontend callback. |
| Security | No private key, seed or signing secret ever exists in the frontend bundle, the database, or the web app's environment variables. **One documented exception (founder-approved):** a worker-only gas-drip key that holds only QIE for network fees (never user funds), has a hard daily cap in code, and is topped up manually. See SECURITY_AND_COMPLIANCE.md §2 (T14) and SYSTEM_ARCHITECTURE.md ADR-005. |
| Accessibility | WCAG 2.2 AA contrast, full keyboard navigation, labelled fields, visible focus. |
| Blockchain abstraction | The business UI never shows "gas", "nonce", "ABI" or "wei". It uses "Network fee" and "Transaction ID". Hashes appear only in detail panels and receipts. |
| Honesty | The UI never implies a bank transfer happened unless a licensed provider confirmed it. |

---

## 7. Module scope (H0)

| # | Module | H0 scope | Deferred |
|---|---|---|---|
| 1 | Auth & onboarding | Email+password signup, email verification, login, logout, password reset, TOTP 2FA (optional per user, can be required per org), create org, connect receiving wallet, team invites with roles | KYB (H1) |
| 2 | Dashboard | Wallet balances (QUSDC + QIE, read on-chain), collected/paid totals, pending/completed/failed counts, 30-day volume chart, recent activity, quick actions | Category analytics (H1) |
| 3 | Payouts ("Send payment") | Pick or add a recipient → amount → review (fee, recipient gets) → sign → live tracking | Bank payouts (H2) |
| 4 | Invoicing | Create/edit/duplicate, customer, line items, tax %, discount, due date, notes, USD, PDF, email/share, public invoice page, pay, statuses incl. **Overdue** (job). The payer always pays the **full outstanding amount**; a smaller on-chain amount goes to UNDER_REVIEW as a mismatch | Non-USD (H2), recurring (H1), partial payments (H1: the `PARTIALLY_PAID` status stays in the schema but is not set in H0) |
| 5 | Payment links | Fixed amount, description, expiry, single-use or reusable, unique URL, copy/share/QR, status, public checkout, optional link to invoice | Variable amount (H1) |
| 6 | Recipients | Individual/business, name, email, country, wallet (checksummed, validated), notes, payment history, search/filter, "verified" when they've confirmed their wallet via signed message | Bank details (H2, tokenised by provider only) |
| 7 | Batch payouts | CSV upload → validate → preview → approval (if required) → one on-chain tx → per-line status → CSV report | |
| 8 | Treasury | Balances of connected wallets, deposit instructions (address + QR), "How to get QUSDC" with QIEDEX link, network-fee balance warning | Fiat balances, withdrawals (H2) |
| 9 | Transactions | Unified list, filters, search, detail drawer (refs, tx hash, explorer link, fee, timestamps), receipt PDF, CSV export | Provider refs (H2) |
| 10 | Notifications | In-app bell + email for: payment initiated, settled on-chain, completed, failed, invoice viewed/paid/overdue, link paid/expired, recipient verified, new login, 2FA changes, team changes | SMS (H1) |
| 11 | Team | Roles: Owner, Admin, Finance, Viewer; invites; approval policy ("payouts above $X need a second approver"); activity log | Spending limits per member (H1) |
| 12 | Admin | `/admin`, PLATFORM_ADMIN only: orgs, users, payments, failed payments, indexer health, audit log viewer. Read-only, except two audited actions: suspending an org, and **resolving under-review payments** (accept as settled, or mark failed; a written reason is required). | Compliance queues (H1) |

### Explicitly out of H0 (do not build, do not fake)
Fiat deposits, fiat balances, bank payouts, FX conversion, custodial balances, KYC/KYB screens that pretend to verify anyone.

---

## 8. Core user journeys

### J1: Get paid via invoice
1. Owner signs up → verifies email → creates org "Acme Studio" → uses the **built-in wallet** as the **receiving wallet** by default (or connects QIE Wallet instead, proving ownership by signing a message).
2. Creates INV-0001 for "Northwind Ltd": 2 line items, 7.5% tax, due in 14 days.
3. **Send** → the client gets an email with `/i/{publicId}`; status `SENT`.
4. The client opens it → `VIEWED` (first view recorded server-side).
5. The client clicks **Pay with wallet** → connects → sees amount, fee and network → approves QUSDC → signs `pay`.
6. The indexer sees `PaymentSettled` with the matching ref → verifies token, amount and merchant → invoice `PAID`, payment `COMPLETED`, ledger posted, receipts emailed to both parties.

### J2: Pay a contractor
1. Add recipient "Ada (Designer, Kenya)" with her wallet. Optionally send her a "verify your wallet" link; she signs a message and the recipient becomes **Verified**.
2. **Send payment** → Ada → 450.00 → review shows: Ada receives 450.00 QUSDC, Tidewire fee, estimated network fee in QIE, total debited.
3. If above the org's approval threshold → `PENDING_APPROVAL` → a second Admin/Owner approves.
4. The sender signs `payout` → `SETTLING` → the indexer confirms → `COMPLETED` (for wallet payouts, on-chain confirmation *is* final delivery).
5. Ada receives an email with a public receipt link.

### J3: Batch payout
CSV `name,email,wallet,amount,reference` (max 200 rows) → row-level validation (checksum, amount > 0, ≤ 6 dp, duplicates, known recipient matched by wallet) → preview with total and fee → approval if needed → one QUSDC approval + one `batchPayout` tx → each line updates from its own event → downloadable report.

### J4: Payment link
"Logo design deposit, $200, expires in 7 days, single-use" → copy `/p/{slug}` or show QR → payer checkout (same flow as J1 step 5) → link `PAID`/closed, or stays open if reusable.

---

## 9. Non-functional requirements

- **Money correctness:** integer base units only (QUSDC has 6 decimals). Never use JS `number` for money.
- **Idempotency:** every mutating API accepts `Idempotency-Key`; every on-chain payment carries a unique `ref`, and the contract refuses to execute an identical payment twice.
- **Performance:** dashboard first contentful paint under 2.5s on a mid-range Android over 4G; public checkout ships < 150 KB of JS before wallet connect.
- **Resilience:** the indexer resumes from its cursor after a restart; replaying blocks is harmless.
- **Mobile-first public pages** (payers open links on phones).
- **Observability:** JSON logs with `requestId`, `orgId`, `paymentId`; Sentry on web and worker.
- **Legal labelling** in the footer and on checkout: "Tidewire is non-custodial software. Payments move directly between wallets on QIE Blockchain. Tidewire does not hold funds or provide banking services." A lawyer must review this before H2.

---

## 10. Success metrics

**MVP launch (definition of done):**
- Contracts deployed **and verified** on QIE Mainnet (chain 1990).
- At least one real invoice payment, one payment-link payment, one single payout and one batch payout on mainnet, with tx hashes in the README.
- Live URL; a stranger can sign up and complete J1 without help.
- 3–5 minute demo video.

**90-day traction targets (QIE milestone categories: wallets, volume, recurring users, merchants, monthly activity, revenue). Founder to confirm:**
- 25 active orgs/month · 300 unique payer/payee wallets · 1,000 settled transactions · ≥40% month-over-month org retention · non-zero fee revenue on-chain.

---

## 11a. Hackathon track: Commerce & Real World

Invoices, payment links, merchant checkout and receipts are exactly the examples QIE lists for **Commerce & Real World** (Merchant Payments, Invoicing, Subscriptions). Payouts and batch payouts overlap with DeFi & Financial Infrastructure ("Stablecoin Payroll, Remittance Rails"), but Tidewire's strength is real business workflow, not DeFi mechanics. The overall and "Most Traction" prizes are open to all tracks. Full reasoning: QIE_FEASIBILITY.md §5.

## 11. QIE hackathon compliance

QIE disqualifies forked/recycled code, copied projects, simple clones, **AI-generated projects with minimal developer contribution**, and projects with no working demo.

- [ ] Fresh repo. No code pasted from earlier hackathon projects.
- [ ] The founder reviews every milestone, makes the architectural calls, runs QA and deployments, and commits with meaningful messages. Keep `docs/PROGRESS_LOG.md` honest about who did what.
- [ ] Credit libraries in the README (OpenZeppelin, Next.js, viem, etc.).
- [ ] Integrate all QIE components listed by the judges (QIE Wallet, QIE, QIE ID, QIEDEX, Oracles) plus QUSDC and the QIE Bridge, as specified in docs/QIE_ECOSYSTEM.md.
- [ ] Mainnet addresses and verified source linked in the submission.

---

## 12. Open decisions (defaults apply until the founder answers)

| ID | Decision | Default |
|---|---|---|
| D1 | UI reference (the brief promised one; none was attached) | Use DESIGN_SYSTEM.md. Swap tokens when the reference arrives; component structure stays. |
| D2 | First market/corridor | Global, English, USD invoices; country is metadata. |
| D3 | Fees | Collection 0.50% (merchant pays); payouts 0%; contract cap 1.00%. |
| D4 | Legal entity | Treat as a prototype; non-custodial disclaimer; no fiat. |
| D5 | Pilot users | Founder recruits 5–10 before launch. |
| D6 | Domain | `*.vercel.app` until bought. |
| D7 | Local settlement token | No testnet is used. Use `MockUSDC` (6 dp) on the local Hardhat chain only; production uses real QUSDC on QIE Mainnet. |
| D8 | QUSDC mainnet address | `0x3F43DA82eC9A4f5285F10FaF1F26EcA7319E5DA5`, **confirmed on the QIE explorer** (verified source, 6 dp). Still run the live checklist before deploy. |
| D9 | Stablecoin liquidity plan (only ~$8.9k QUSDC exists) | Contact the QIE team for liquidity/on-ramp support; pilot with crypto-native merchants; build the "Get QUSDC" flow. See QIE_FEASIBILITY.md §3.1 |
| D10 | Accept WUSDC as a second token (H1)? | No in H0; decide after the pilot |
| D11 | Environments and demo | **Decided:** exactly two environments: local (Hardhat + MockUSDC) and production (QIE Mainnet + real QUSDC). No testnet, no staging, no fake demo build. Judges use the live mainnet app with small real amounts: the founder creates a demo business account and funds a demo payer wallet, and the README documents a $0.10 test invoice. |
| D12 | Gas drip for built-in wallets | **Decided:** option A (ACCOUNT_TYPES.md §4.3) as an explicit, documented exception to the "no server key" rule: one worker-only key holding only QIE, hard daily cap in code, topped up manually. |
| D13 | Local tooling | **Decided:** Node `>=22 <25` (CI on 22 and 24), pnpm, hosted Neon Postgres (one dev DB, one test DB), no Docker, `EMAIL_TRANSPORT=console` in dev. |

---

## 13. UI glossary

| Internal | UI text |
|---|---|
| QUSDC | "USD (QUSDC)" in tables; "digital dollars (QUSDC)" in help text |
| tx hash | "Transaction ID" |
| gas | "Network fee" |
| receiving wallet | "Receiving wallet" |
| ref | not shown |
| confirmed on chain | "Confirmed on QIE" |
| TidewireRouter | not shown |