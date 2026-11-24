# Tidewire: Account Types & Wallets

> Founder decision (24 Nov 2026): signup offers **three account types, in this order: Individual → Business → Global**. Users get a **built-in (embedded) wallet by default** and can **also connect their own wallet** (QIE Wallet / MetaMask).
> This document is the single source of truth for account types. Where it conflicts with older text in other docs, this document wins.

---

## 1. The three account types

| | **Individual** | **Business** | **Global** |
|---|---|---|---|
| Who | Freelancers, remote workers, anyone sending or receiving dollars | One company in one country | A company operating in several countries |
| Signup asks | Name, email, password, country, @handle | + business name, business country | + parent company name, HQ country, first entity |
| Home screen | Mobile-style wallet home (§3) | Business dashboard (sidebar app) | Consolidated dashboard across entities + entity switcher |
| Send money | To @handle, wallet address or QR | Payouts, batch payouts | Payouts/batches per entity |
| Receive money | @handle, QR, address, payment links | Invoices, payment links | Invoices/links per entity |
| Team | No (single user) | Yes (roles, approvals) | Yes, per entity + group-level admins |
| Wallets | 1 built-in wallet (+ optional connected) | Built-in or connected receiving wallet; more wallets allowed | Per-entity receiving wallets |
| Upgrade path | "Upgrade to Business" keeps history | "Upgrade to Global" turns the business into the first entity | n/a |

**Implementation rule (keeps all existing logic intact):** every account is an `Organization`.
- Individual → a personal organization (`accountType = INDIVIDUAL`) with exactly one member, created automatically at signup.
- Business → `accountType = BUSINESS` (as previously specified).
- Global → a parent organization (`accountType = GLOBAL`) whose **entities** are child organizations (`parentId`), each of type `BUSINESS` with its own country, invoice prefix, wallets and members.

Because every payment, invoice, ledger entry and permission is already org-scoped, no payment-engine logic changes.

---

## 2. Signup flow

```
/register
  Step 1: "How will you use Tidewire?" — three large cards in this order:
          ① Individual   "Send, receive and hold digital dollars"
          ② Business     "Invoice clients and pay your team"
          ③ Global       "Run payments for companies in several countries"
  Step 2: Details (fields depend on the type, see §1)
  Step 3: Verify email (6-digit code or link)
  Step 4: Wallet: "Your Tidewire wallet is ready" (built-in, created automatically)
          + secondary link "I already have a wallet: connect QIE Wallet / MetaMask instead"
  Step 5: Done → route by type:
          Individual → /home        Business → /app        Global → /app?view=group
```

Individuals pick a unique **@handle** (3–20 chars, `a–z 0–9 _`, case-insensitive, reserved words blocked: admin, support, tidewire, qie, …). Business and Global accounts get an optional public handle for payment pages (`tidewire.app/@acme`).

---

## 3. Individual account home (layout reference supplied by the founder)

The founder supplied a screenshot of a consumer stablecoin wallet as a **layout reference**. Copy the *structure*, **not** the other product's branding, colors, name or icons. Tidewire tokens from DESIGN_SYSTEM.md apply.

```
┌──────────────────────── top bar ────────────────────────┐
│ @handle                [ Digital dollars ]       🔔     │   (segment control: single tab in H0;
└─────────────────────────────────────────────────────────┘    future tabs e.g. "Savings" stay hidden until real)
        ┌──────────── balance card (dark surface) ────────────┐
        │                                        [QR] Scan    │
        │                Total balance  👁                    │   eye toggles hide/show amounts
        │               USD 0.00                              │   = QUSDC balance of all user wallets
        │                [ USD ▸ ]                            │   currency sheet: USD only in H0;
        │                                                     │   others listed as "Coming soon"
        │                [ Assets ▸ ]                         │   per-wallet / per-token breakdown
        └─────────────────────────────────────────────────────┘
     [ Send ]     [ Bills ]     [ Add cash ]     [ Receive ]      4 round action tiles
     Recent activity                                   View all ▸
     ── list: avatar/initials · name or @handle · time · ±amount · status ──
┌──────────────────────── bottom nav ─────────────────────┐
│   Home        Services        Cards        Profile      │
└─────────────────────────────────────────────────────────┘
```

| Element | H0 behaviour (real) | Not yet (shown honestly) |
|---|---|---|
| Total balance | Sum of QUSDC across the user's wallets, read on-chain (15 s cache) | |
| Scan | Opens camera; decodes Tidewire QR (`tidewire:@handle?amount=`), EIP-681 or plain address → prefilled Send | |
| USD ▸ | Sheet showing USD (QUSDC) | Other currencies "Coming soon" |
| Assets ▸ | QUSDC + QIE (network-fee balance) per wallet, with "Get QIE for network fees" | |
| **Send** | To @handle, address, or QR → amount → review (fee, network fee) → confirm → live status | |
| **Bills** | Opens a "Coming soon" sheet with a waitlist button | Bill payments need licensed partners (H2) |
| **Add cash** | "Receive from another wallet" (address + QR) and "Get QUSDC" guide (bridge USDC → QUSDC, QIEDEX link) | Card/bank top-up "Coming soon" (needs licensed on-ramp, H2) |
| **Receive** | QR + @handle + address + copy/share; optional amount to create a request; "Create payment link" | |
| Recent activity | Last 10 payments, tap for details sheet with Transaction ID + explorer link | |
| Services tab | Payment links, Request money, "Upgrade to Business"; future services listed as Coming soon | |
| Cards tab | Full "Coming soon" page explaining cards need a licensed issuer (H2), with waitlist | No fake card images with numbers |
| Profile tab | Name, @handle, country, wallets (built-in + connected), security (password, 2FA, sessions), notifications, sign out | |

Responsive: this is a **mobile-first** layout. On desktop it renders centered at max-width 480 px with the bottom nav, as in the reference.

---

## 4. Wallets: built-in by default, connect optional

### 4.1 Built-in (embedded) wallet
- Created automatically after email verification using an **embedded-wallet provider** (candidates: Privy, Dynamic, thirdweb, Web3Auth). **Pick the provider only after confirming in its current docs that it supports a custom EVM chain with chain ID 1990 (QIE Mainnet).** Record the evidence in PROGRESS_LOG.
- Must be **non-custodial**: Tidewire's servers never hold or can reconstruct the private key. The provider's key-splitting/MPC model must be documented in SECURITY_AND_COMPLIANCE.md before launch.
- Users can **export their private key** from Profile → Wallets (provider feature), with strong warnings.
- Signing happens in the provider's secure iframe/SDK; the app only receives signatures and tx hashes.

### 4.2 Connected (external) wallet
- QIE Wallet first (EIP-6963 `me.qiewallet`), MetaMask as fallback (as in BLOCKCHAIN_ARCHITECTURE.md §7).
- Ownership proven by signing a message (existing wallet challenge flow).
- A user can have both; one wallet per org is marked **receiving**; the user chooses the **paying** wallet at confirmation time.

### 4.3 Network fees (QIE gas) for built-in wallets: ⚠️ founder decision
New built-in wallets start with 0 QIE, so they can't pay network fees. Options:

| Option | How | Trade-off |
|---|---|---|
| **A. Gas drip (default)** | After email verification + first login, a platform "gas faucet" wallet sends a tiny amount of QIE (e.g. enough for ~50 txs) once per verified user, rate-limited | Simple. The faucet wallet holds **only QIE for gas**, never user funds. Needs anti-abuse (1 per verified email + device fingerprint + daily cap) |
| B. Sponsored gas (ERC-4337 paymaster) | Provider or bundler pays gas | Only if a bundler/paymaster exists for QIE chain 1990; **unverified**, check before choosing |
| C. User buys QIE | "Get QIE" guide | Worst UX for non-crypto users |

Default to **A** unless B is confirmed to work on QIE. The faucet key lives in the worker's secret store (never the web app), is topped up manually, and has a hard daily spend cap in code.

---

## 5. Global accounts (multi-country business)

- **Group** (parent org, `accountType = GLOBAL`): name, HQ country, group admins.
- **Entities** (child orgs, `parentId = group.id`): each has legal name, country, invoice prefix, receiving wallet(s), members, approval policy.
- **Entity switcher** in the top bar: "All entities" (consolidated, read-only views) or a single entity (full actions).
- **Consolidated views:** dashboard totals, transactions list (with an Entity column), reports grouped by entity/country, CSV export.
- **Permissions:** `GROUP_ADMIN` (new role on the parent) can create entities, see everything, and act in any entity; entity members only see their entity.
- **Inter-entity transfers:** an entity can pay another entity of the same group (shown as an "Internal transfer", ledger-tagged, excluded from external revenue in reports).
- Limits in H0: up to 10 entities per group.

---

## 6. Data model changes (apply on top of DATABASE_SCHEMA.md)

```prisma
enum AccountType { INDIVIDUAL BUSINESS GLOBAL }
enum WalletKind { EMBEDDED EXTERNAL }

model User {
  // + existing fields
  handle   String? @unique   // lowercase, for individuals (required) and optional for others
  country  String?
}

model Organization {
  // + existing fields
  accountType AccountType @default(BUSINESS)
  parentId    String?                       // set for entities of a GLOBAL group
  parent      Organization?  @relation("Entities", fields: [parentId], references: [id])
  entities    Organization[] @relation("Entities")
  handle      String?  @unique              // public payment page handle (optional)
  @@index([parentId])
}

model Wallet {
  // + existing fields
  kind            WalletKind @default(EXTERNAL)
  provider        String?    // e.g. "privy" for EMBEDDED; null for EXTERNAL
  isDefaultPaying Boolean    @default(false)
}

enum OrgRole { OWNER ADMIN FINANCE VIEWER GROUP_ADMIN }

enum PaymentKind { INVOICE PAYMENT_LINK PAYOUT BATCH_PAYOUT TRANSFER INTERNAL_TRANSFER }
// TRANSFER = individual send (to @handle/address). Settled via router.payout() (payoutFeeBps applies; default 0).
// INTERNAL_TRANSFER = between entities of one Global group.

model GasDrip {             // §4.3 option A
  id        String   @id @default(cuid())
  userId    String   @unique
  address   String
  amountWei Decimal  @db.Decimal(78, 0)
  txHash    String?
  status    String   // PENDING | SENT | FAILED
  createdAt DateTime @default(now())
}
```

Constraints: individual orgs have exactly one membership (service-enforced); a child org cannot itself have children; `handle` is stored lowercase.

---

## 7. API additions (apply on top of API_SPECIFICATION.md)

| Method | Path | Notes |
|---|---|---|
| POST | `/api/v1/signup/complete` | `{ accountType, name, country, handle?, businessName?, entity? }` → creates the user's org(s) after Better Auth sign-up; idempotent |
| GET | `/api/v1/handles/{handle}/available` | rate-limited |
| GET | `/api/v1/handles/{handle}` | public profile for sending: display name, avatar initials, verified receiving wallet (short) |
| POST | `/api/v1/transfers/quote` | `{ to: "@handle" \| "0x…", amount }` |
| POST | `/api/v1/transfers` **[I]** | creates a TRANSFER payment; returns tx params for `payout()` |
| GET | `/api/v1/home` | individual home view model: balance, wallets, last 10 activities |
| POST | `/api/v1/upgrade` | `{ to: "BUSINESS" \| "GLOBAL", businessName, … }` keeps history |
| GET/POST | `/api/v1/group/entities` | GROUP_ADMIN only |
| GET | `/api/v1/group/summary` | consolidated dashboard |
| POST | `/api/v1/wallets/embedded` | registers the embedded wallet address after the provider creates it (server verifies a signature from it) |
| POST | `/api/v1/gas-drip` | one-time, verified users with an embedded wallet; worker job sends QIE |

---

## 8. Build order (inserted into the roadmap)

- **M3** (auth) now includes: account-type selection, handles, embedded wallet provider integration, connect-own-wallet option, personal-org creation, routing by type.
- **M5b, Individual experience** (after M5): the mobile home (§3), Send to @handle/address/QR, Receive, Add cash guide, Services/Cards/Profile tabs, gas drip.
- **M12b, Global accounts** (after M12): groups, entities, entity switcher, consolidated views, GROUP_ADMIN, internal transfers.