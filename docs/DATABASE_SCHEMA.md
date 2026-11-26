# Tidewire: Database Schema

> PostgreSQL 16 · Prisma 6 · file: `packages/db/prisma/schema.prisma`
> Rules: money is **`Decimal @db.Decimal(78,0)`** holding integer base units (QUSDC: 1.00 USD = 1_000_000). Convert to/from `bigint` only in `packages/db/src/money.ts`. IDs are `cuid2` strings. Every tenant table has `organizationId` and an index on it.

---

## 1. Entity map

```
User ─< Membership >─ Organization ─< Wallet
                          │
                          ├─< Recipient ─< Payment (direction=OUT)
                          ├─< Customer ─< Invoice ─< InvoiceLineItem
                          │                   └─< Payment (direction=IN)
                          ├─< PaymentLink ─< Payment (direction=IN)
                          ├─< Batch ─< Payment (direction=OUT, batchId)
                          ├─< Approval (on Payment or Batch)
                          ├─< Notification
                          ├─< AuditLog
                          └─< LedgerAccount ─< LedgerEntry >─ LedgerTransaction

ChainEvent (global, unique txHash+logIndex)   ChainCursor (global)
IdempotencyKey (per org or per public scope)  Session / Verification / TwoFactor (auth)
```

---

## 2. Prisma schema (authoritative; implement verbatim, then extend)

> **As implemented in M2 (24 Nov 2026), the real `schema.prisma` differs from the listing below in four deliberate ways. The file in `packages/db/prisma/` is the source of truth.**
>
> 1. **Enums are one value per line.** Prisma rejects the single-line `enum X { A B }` form used below for compactness (it produced 204 validation errors). Values and order are unchanged.
> 2. **`onDelete: Restrict`** (not `Cascade`) on every relation that points at an append-only table or its parent: `Payment.organization`, `PaymentEvent.payment`, `LedgerAccount.organization`, `AuditLog.organization` and `AuditLog.actor`. See the note under §3 for why. Every other tenant relation keeps `Cascade`.
> 3. **`PaymentKind` also has `TRANSFER` and `INTERNAL_TRANSFER`** (approved 24 Nov 2026), and `Payment.mirrorOfId String? @unique` links the receiver-side mirror payment to the sender's payment.
> 4. **A partial unique index `ledger_platform_account`** on `LedgerAccount(code, currency) WHERE organizationId IS NULL` (§3). `@@unique([organizationId, code, currency])` does not protect platform accounts, because Postgres treats NULLs as distinct.
>
> Added after M2 review (migration `20261124130000_unmatched_and_quoted`):
>
> 5. **`Payment.quotedAmountUnits Decimal(78,0)`**: the amount the intent asked for. Set at creation and **never changed** (a trigger `payment_quoted_amount_immutable` forbids it; `CHECK > 0`). `amountUnits` is replaced by the on-chain amount when an admin accepts an under/over-payment, so the original quote would otherwise be lost. Events are matched against the quote.
> 6. **`UnmatchedIncoming`** (tenant-scoped, one row per `ChainEvent`): a transfer that reached a merchant's receiving wallet carrying a payment's `ref` but not matching it (different amount or token, or the payment was already settled or under review). It never changes the payment; it is logged so the merchant can reconcile the money. Relations are `Restrict` (it is a record of money movement). See PAYMENT_ENGINE.md §3.3.
>
> Added in M3 (migration `20261124140000_auth_accounts_wallets`), trimmed to the hackathon scope (no Global entities, no group admins, no gas drip yet):
>
> 7. **`AccountType { INDIVIDUAL BUSINESS GLOBAL }`** and `Organization.accountType` (default `BUSINESS`), `Organization.handle` (unique, optional). `GLOBAL` exists in the enum so the column type never has to change, but nothing creates it and signup does not offer it. `parentId` and `GROUP_ADMIN` are not added until Global accounts exist.
> 8. **`User.handle`** (unique, lowercase) and **`User.country`**. The database enforces `^[a-z0-9_]{3,20}$` on both `User.handle` and `Organization.handle` (`user_handle_format`, `org_handle_format`), so two spellings of one handle can never exist. A handle is one namespace across people and organizations (the service checks both tables).
> 9. **`WalletKind { EMBEDDED EXTERNAL }`**, `Wallet.kind` (default `EXTERNAL`), `Wallet.provider`, `Wallet.isDefaultPaying`, and **`Wallet.linkedByUserId`** (the user who signed the ownership message; wallet login only accepts a wallet linked by exactly one user). `GasDrip` is not added yet (M5b).
> 10. **`WalletChallenge`**: the single-use, 10-minute nonce behind wallet login and wallet linking (`purpose` = `wallet_login` | `wallet_link`, address lowercase, chain, optional user and organization, `usedAt`). A nonce is consumed atomically (`updateMany ... WHERE usedAt IS NULL AND expiresAt > now`) **before** the signature is checked, so a replay is rejected whether or not the signature was valid.
> 11. **`Account`** gains Better Auth's OAuth columns (`accessToken`, `refreshToken`, `idToken`, the two expiry timestamps, `scope`) so the table matches `getAuthTables()` of the installed Better Auth exactly. Everything else Better Auth needs (`user`, `session`, `verification`) already matched; our extras (`platformRole`, `Session.activeOrganizationId`, …) are harmless to it. Ids come from the database default (`generateId: false`).

```prisma
generator client {
  provider = "prisma-client-js"
}

datasource db {
  provider = "postgresql"
  url      = env("DATABASE_URL")
}

// ───────────────────────── Identity ─────────────────────────

model User {
  id               String       @id @default(cuid())
  email            String       @unique
  emailVerified    Boolean      @default(false)
  name             String
  image            String?
  platformRole     PlatformRole @default(USER)
  twoFactorEnabled Boolean      @default(false)
  createdAt        DateTime     @default(now())
  updatedAt        DateTime     @updatedAt

  memberships   Membership[]
  sessions      Session[]
  accounts      Account[]
  notifications Notification[]
  auditLogs     AuditLog[]     @relation("actor")
}

enum PlatformRole {
  USER
  PLATFORM_ADMIN
}

// Better Auth core tables (names/fields must match the installed Better Auth version;
// regenerate with its CLI and reconcile — do not hand-edit after generation).
model Session {
  id        String   @id @default(cuid())
  userId    String
  token     String   @unique
  expiresAt DateTime
  ipAddress String?
  userAgent String?
  activeOrganizationId String?
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt
  user      User     @relation(fields: [userId], references: [id], onDelete: Cascade)
  @@index([userId])
}

model Account {
  id           String   @id @default(cuid())
  userId       String
  accountId    String
  providerId   String
  password     String?  // hash managed by Better Auth
  createdAt    DateTime @default(now())
  updatedAt    DateTime @updatedAt
  user         User     @relation(fields: [userId], references: [id], onDelete: Cascade)
  @@index([userId])
}

model Verification {
  id         String   @id @default(cuid())
  identifier String
  value      String
  expiresAt  DateTime
  createdAt  DateTime @default(now())
  updatedAt  DateTime @updatedAt
  @@index([identifier])
}

model TwoFactor {
  id          String @id @default(cuid())
  userId      String @unique
  secret      String // encrypted by Better Auth
  backupCodes String // encrypted by Better Auth
}

// ───────────────────────── Organizations ─────────────────────────

model Organization {
  id                    String    @id @default(cuid())
  name                  String
  slug                  String    @unique
  country               String?   // ISO 3166-1 alpha-2
  logoUrl               String?
  invoicePrefix         String    @default("INV")
  nextInvoiceNumber     Int       @default(1)
  require2fa            Boolean   @default(false)
  approvalThresholdUnits Decimal? @db.Decimal(78, 0) // payouts >= this need approval; null = never
  status                OrgStatus @default(ACTIVE)
  kybStatus             KybStatus @default(NOT_STARTED) // H1
  createdAt             DateTime  @default(now())
  updatedAt             DateTime  @updatedAt

  memberships  Membership[]
  invitations  Invitation[]
  wallets      Wallet[]
  recipients   Recipient[]
  customers    Customer[]
  invoices     Invoice[]
  paymentLinks PaymentLink[]
  payments     Payment[]
  batches      Batch[]
  approvals    Approval[]
  auditLogs    AuditLog[]
  notifications Notification[]
  ledgerAccounts LedgerAccount[]
}

enum OrgStatus { ACTIVE SUSPENDED }
enum KybStatus { NOT_STARTED PENDING APPROVED REJECTED }

model Membership {
  id             String   @id @default(cuid())
  organizationId String
  userId         String
  role           OrgRole
  createdAt      DateTime @default(now())
  organization   Organization @relation(fields: [organizationId], references: [id], onDelete: Cascade)
  user           User         @relation(fields: [userId], references: [id], onDelete: Cascade)
  @@unique([organizationId, userId])
  @@index([userId])
}

enum OrgRole { OWNER ADMIN FINANCE VIEWER }

model Invitation {
  id             String   @id @default(cuid())
  organizationId String
  email          String
  role           OrgRole
  tokenHash      String   @unique // sha256 of the emailed token
  invitedById    String
  expiresAt      DateTime
  acceptedAt     DateTime?
  revokedAt      DateTime?
  createdAt      DateTime @default(now())
  organization   Organization @relation(fields: [organizationId], references: [id], onDelete: Cascade)
  @@index([organizationId])
}

// Wallets the org controls (receiving wallet, paying wallets). Ownership proven by signature.
model Wallet {
  id             String   @id @default(cuid())
  organizationId String
  chainId        Int
  address        String   // EIP-55 checksummed
  label          String
  isReceiving    Boolean  @default(false) // exactly one receiving wallet per org+chain (enforced in service + partial unique index)
  verifiedAt     DateTime?
  verificationSig String?
  createdAt      DateTime @default(now())
  organization   Organization @relation(fields: [organizationId], references: [id], onDelete: Cascade)
  @@unique([organizationId, chainId, address])
  @@index([chainId, address])
}

// ───────────────────────── Counterparties ─────────────────────────

model Recipient {
  id             String         @id @default(cuid())
  organizationId String
  type           CounterpartyType
  name           String
  email          String?
  country        String?
  chainId        Int
  walletAddress  String         // checksummed
  verifiedAt     DateTime?      // recipient signed an ownership message
  notes          String?
  archivedAt     DateTime?
  createdAt      DateTime       @default(now())
  updatedAt      DateTime       @updatedAt
  organization   Organization   @relation(fields: [organizationId], references: [id], onDelete: Cascade)
  payments       Payment[]
  @@unique([organizationId, chainId, walletAddress])
  @@index([organizationId, name])
}

enum CounterpartyType { INDIVIDUAL BUSINESS }

model Customer {
  id             String   @id @default(cuid())
  organizationId String
  type           CounterpartyType @default(BUSINESS)
  name           String
  email          String?
  country        String?
  addressLine    String?
  taxId          String?
  createdAt      DateTime @default(now())
  updatedAt      DateTime @updatedAt
  organization   Organization @relation(fields: [organizationId], references: [id], onDelete: Cascade)
  invoices       Invoice[]
  @@index([organizationId, name])
}

// ───────────────────────── Invoices & links ─────────────────────────

model Invoice {
  id             String        @id @default(cuid())
  organizationId String
  customerId     String
  publicId       String        @unique // 22-char random, used in /i/{publicId}
  number         String        // e.g. INV-0001, unique per org
  status         InvoiceStatus @default(DRAFT)
  currency       String        @default("USD")
  tokenSymbol    String        @default("QUSDC")
  issueDate      DateTime
  dueDate        DateTime
  subtotalUnits  Decimal       @db.Decimal(78, 0)
  discountUnits  Decimal       @db.Decimal(78, 0) @default(0)
  taxBps         Int           @default(0)       // 750 = 7.50%
  taxUnits       Decimal       @db.Decimal(78, 0) @default(0)
  totalUnits     Decimal       @db.Decimal(78, 0)
  paidUnits      Decimal       @db.Decimal(78, 0) @default(0)
  notes          String?
  footer         String?
  sentAt         DateTime?
  firstViewedAt  DateTime?
  paidAt         DateTime?
  cancelledAt    DateTime?
  createdById    String
  createdAt      DateTime      @default(now())
  updatedAt      DateTime      @updatedAt
  organization   Organization  @relation(fields: [organizationId], references: [id], onDelete: Cascade)
  customer       Customer      @relation(fields: [customerId], references: [id])
  lineItems      InvoiceLineItem[]
  payments       Payment[]
  paymentLinks   PaymentLink[]
  @@unique([organizationId, number])
  @@index([organizationId, status])
  @@index([status, dueDate])
}

// PARTIALLY_PAID is reserved for H1 (partial payments). It is NEVER set in H0: the payer always pays the full outstanding amount.
enum InvoiceStatus { DRAFT SENT VIEWED PARTIALLY_PAID PAID OVERDUE CANCELLED }

model InvoiceLineItem {
  id            String  @id @default(cuid())
  invoiceId     String
  position      Int
  description   String
  quantityMilli Int     // quantity × 1000 (supports 1.5 hours = 1500)
  unitPriceUnits Decimal @db.Decimal(78, 0)
  amountUnits   Decimal @db.Decimal(78, 0) // round_half_up(quantityMilli * unitPrice / 1000)
  invoice       Invoice @relation(fields: [invoiceId], references: [id], onDelete: Cascade)
  @@index([invoiceId])
}

model PaymentLink {
  id             String            @id @default(cuid())
  organizationId String
  slug           String            @unique // 10-char random, /p/{slug}
  title          String
  description    String?
  amountUnits    Decimal           @db.Decimal(78, 0)
  currency       String            @default("USD")
  tokenSymbol    String            @default("QUSDC")
  singleUse      Boolean           @default(true)
  expiresAt      DateTime?
  invoiceId      String?
  status         PaymentLinkStatus @default(ACTIVE)
  paymentsCount  Int               @default(0)
  createdById    String
  createdAt      DateTime          @default(now())
  updatedAt      DateTime          @updatedAt
  organization   Organization      @relation(fields: [organizationId], references: [id], onDelete: Cascade)
  invoice        Invoice?          @relation(fields: [invoiceId], references: [id])
  payments       Payment[]
  @@index([organizationId, status])
}

enum PaymentLinkStatus { ACTIVE PAID EXPIRED DISABLED }

// ───────────────────────── Payments ─────────────────────────

model Payment {
  id               String          @id @default(cuid())
  organizationId   String
  direction        PaymentDirection
  kind             PaymentKind
  status           PaymentStatus   @default(DRAFT)

  invoiceId        String?
  paymentLinkId    String?
  recipientId      String?
  batchId          String?

  ref              String          @unique // 0x + 64 hex, random, the on-chain ref. For a mirror row: keccak256(abi.encode(ref, "mirror")), derived, never used on chain
  mirrorOfId       String?         @unique // set only on the receiver-side mirror of a TRANSFER / INTERNAL_TRANSFER (PAYMENT_ENGINE.md §5); points at the sender's payment
  chainId          Int
  tokenAddress     String
  tokenSymbol      String
  tokenDecimals    Int

  quotedAmountUnits Decimal        @db.Decimal(78, 0) // the amount the intent asked for: set at creation, NEVER changed (trigger)
  amountUnits      Decimal         @db.Decimal(78, 0) // gross: what payer sends (IN) / what recipient gets (OUT); replaced by the on-chain amount on admin accept
  feeUnits         Decimal         @db.Decimal(78, 0) // quoted fee; replaced by on-chain fee when settled
  netUnits         Decimal         @db.Decimal(78, 0) // IN: merchant receives; OUT: sender pays (amount+fee)
  feeBpsQuoted     Int

  sourceCurrency   String          @default("USD")
  destCurrency     String          @default("USD")
  fxRate           String?         // decimal string, H2 only; null = 1:1 stablecoin
  fundingMethod    FundingMethod   @default(WALLET)
  payoutMethod     PayoutMethod?   // OUT only
  providerId       String          @default("onchain_wallet")
  providerRef      String?

  payerAddress     String?         // known after settlement (IN) or sender wallet (OUT)
  beneficiaryAddress String        // merchant receiving wallet (IN) / recipient wallet (OUT)
  txHash           String?
  blockNumber      BigInt?
  logIndex         Int?

  failureCode      String?
  failureMessage   String?
  description      String?
  createdById      String?         // null for public checkout
  expiresAt        DateTime?       // for AWAITING_FUNDING intents
  submittedAt      DateTime?
  settledAt        DateTime?
  completedAt      DateTime?
  createdAt        DateTime        @default(now())
  updatedAt        DateTime        @updatedAt

  organization     Organization    @relation(fields: [organizationId], references: [id], onDelete: Restrict)
  invoice          Invoice?        @relation(fields: [invoiceId], references: [id])
  paymentLink      PaymentLink?    @relation(fields: [paymentLinkId], references: [id])
  recipient        Recipient?      @relation(fields: [recipientId], references: [id])
  batch            Batch?          @relation(fields: [batchId], references: [id])
  mirrorOf         Payment?        @relation("PaymentMirror", fields: [mirrorOfId], references: [id])
  mirror           Payment?        @relation("PaymentMirror")
  events           PaymentEvent[]
  approvals        Approval[]

  @@index([organizationId, status, createdAt])
  @@index([organizationId, direction, createdAt])
  @@index([txHash])
  @@index([status, expiresAt])
}

// A stray transfer that reached the merchant's wallet with a payment's ref but did not match it (see §2 note 6).
model UnmatchedIncoming {
  id             String   @id @default(cuid())
  organizationId String
  paymentId      String
  chainEventId   String   @unique
  ref            String
  chainId        Int
  tokenAddress   String
  fromAddress    String
  toAddress      String
  amountUnits    Decimal  @db.Decimal(78, 0)
  txHash         String
  logIndex       Int
  reason         String   // settlement_mismatch | unexpected_sender | ref_reused_after_settlement | under_review
  diffs          Json?
  createdAt      DateTime @default(now())
  organization   Organization @relation(fields: [organizationId], references: [id], onDelete: Restrict)
  payment        Payment      @relation(fields: [paymentId], references: [id], onDelete: Restrict)
  chainEvent     ChainEvent   @relation(fields: [chainEventId], references: [id], onDelete: Restrict)
  @@index([organizationId, createdAt])
  @@index([paymentId])
}

enum PaymentDirection { IN OUT }
enum PaymentKind { INVOICE PAYMENT_LINK PAYOUT BATCH_PAYOUT TRANSFER INTERNAL_TRANSFER }
enum PaymentStatus {
  DRAFT
  PENDING_APPROVAL
  AWAITING_FUNDING
  SETTLING            // tx submitted, not yet confirmed (UI: "Confirming on QIE")
  SETTLED_ON_CHAIN    // confirmed on chain; final for wallet delivery
  PAYOUT_PROCESSING   // H2: fiat provider working
  COMPLETED
  FAILED
  CANCELLED
  EXPIRED
  REFUNDED            // H2
  UNDER_REVIEW        // mismatched settlement, compliance hold
}
enum FundingMethod { WALLET }
enum PayoutMethod { WALLET BANK_TRANSFER MOBILE_MONEY }

// Append-only status history.
model PaymentEvent {
  id        String        @id @default(cuid())
  paymentId String
  fromStatus PaymentStatus?
  toStatus  PaymentStatus
  reason    String?
  source    EventSource
  data      Json?
  createdAt DateTime      @default(now())
  // Restrict, not Cascade: PaymentEvent is append-only (a DB trigger forbids DELETE).
  payment   Payment       @relation(fields: [paymentId], references: [id], onDelete: Restrict)
  @@index([paymentId, createdAt])
}

enum EventSource { USER SYSTEM INDEXER RECONCILER PROVIDER ADMIN }

model Batch {
  id             String       @id @default(cuid())
  organizationId String
  name           String
  ref            String       @unique // batchRef on chain
  status         BatchStatus  @default(DRAFT)
  chainId        Int
  tokenAddress   String
  rowCount       Int
  validCount     Int
  totalUnits     Decimal      @db.Decimal(78, 0)
  feeUnits       Decimal      @db.Decimal(78, 0)
  sourceFileName String
  validationReport Json        // [{row, field, message}]
  txHash         String?
  createdById    String
  submittedAt    DateTime?
  settledAt      DateTime?
  createdAt      DateTime     @default(now())
  updatedAt      DateTime     @updatedAt
  organization   Organization @relation(fields: [organizationId], references: [id], onDelete: Cascade)
  payments       Payment[]
  approvals      Approval[]
  @@index([organizationId, createdAt])
}

enum BatchStatus { DRAFT VALIDATED PENDING_APPROVAL AWAITING_FUNDING SETTLING COMPLETED FAILED CANCELLED }

model Approval {
  id             String         @id @default(cuid())
  organizationId String
  paymentId      String?
  batchId        String?
  requestedById  String
  decidedById    String?
  decision       ApprovalDecision @default(PENDING)
  comment        String?
  createdAt      DateTime       @default(now())
  decidedAt      DateTime?
  organization   Organization   @relation(fields: [organizationId], references: [id], onDelete: Cascade)
  payment        Payment?       @relation(fields: [paymentId], references: [id])
  batch          Batch?         @relation(fields: [batchId], references: [id])
  @@index([organizationId, decision])
}

enum ApprovalDecision { PENDING APPROVED REJECTED }

// ───────────────────────── Ledger (double entry) ─────────────────────────

model LedgerAccount {
  id             String   @id @default(cuid())
  organizationId String?  // null = platform account
  code           String   // see PAYMENT_ENGINE.md §5
  currency       String   // "QUSDC"
  normalSide     Side
  createdAt      DateTime @default(now())
  organization   Organization? @relation(fields: [organizationId], references: [id], onDelete: Restrict)
  entries        LedgerEntry[]
  @@unique([organizationId, code, currency]) // platform accounts (organizationId NULL): see the partial index in §3
}

enum Side { DEBIT CREDIT }

model LedgerTransaction {
  id          String   @id @default(cuid())
  idempotencyKey String @unique // e.g. "payment:{paymentId}:settle"
  paymentId   String?
  description String
  occurredAt  DateTime
  createdAt   DateTime @default(now())
  entries     LedgerEntry[]
  @@index([paymentId])
}

model LedgerEntry {
  id            String   @id @default(cuid())
  transactionId String
  accountId     String
  side          Side
  amountUnits   Decimal  @db.Decimal(78, 0) // always > 0
  currency      String
  createdAt     DateTime @default(now())
  transaction   LedgerTransaction @relation(fields: [transactionId], references: [id])
  account       LedgerAccount     @relation(fields: [accountId], references: [id])
  @@index([accountId, createdAt])
}

// ───────────────────────── Chain ─────────────────────────

model ChainCursor {
  id        String   @id // "{chainId}:{contractAddress}"
  chainId   Int
  contract  String
  lastBlock BigInt
  updatedAt DateTime @updatedAt
}

model ChainEvent {
  id          String   @id @default(cuid())
  chainId     Int
  contract    String
  eventName   String
  txHash      String
  logIndex    Int
  blockNumber BigInt
  blockTime   DateTime
  ref         String?
  args        Json     // bigint values serialised as strings
  processedAt DateTime?
  error       String?
  createdAt   DateTime @default(now())
  @@unique([chainId, txHash, logIndex])
  @@index([ref])
}

// ───────────────────────── Platform ─────────────────────────

model IdempotencyKey {
  id           String   @id @default(cuid())
  scope        String   // "org:{orgId}" or "public:{ipHash}"
  key          String
  requestHash  String   // sha256 of method+path+body
  responseCode Int?
  responseBody Json?
  lockedUntil  DateTime?
  createdAt    DateTime @default(now())
  @@unique([scope, key])
  @@index([createdAt])
}

model Notification {
  id             String   @id @default(cuid())
  organizationId String?
  userId         String
  type           String   // e.g. "payment.completed"
  title          String
  body           String
  href           String?
  readAt         DateTime?
  emailedAt      DateTime?
  createdAt      DateTime @default(now())
  organization   Organization? @relation(fields: [organizationId], references: [id], onDelete: Cascade)
  user           User     @relation(fields: [userId], references: [id], onDelete: Cascade)
  @@index([userId, readAt, createdAt])
}

model AuditLog {
  id             String   @id @default(cuid())
  organizationId String?
  actorUserId    String?
  actorType      String   // "user" | "system" | "admin"
  action         String   // e.g. "payout.approved", "org.suspended"
  targetType     String
  targetId       String
  ip             String?
  userAgent      String?
  metadata       Json?
  createdAt      DateTime @default(now())
  // Restrict, not the optional-relation default SetNull: SetNull would UPDATE an append-only table.
  organization   Organization? @relation(fields: [organizationId], references: [id], onDelete: Restrict)
  actor          User?    @relation("actor", fields: [actorUserId], references: [id], onDelete: Restrict)
  @@index([organizationId, createdAt])
  @@index([targetType, targetId])
}
```

---

## 3. Raw SQL migrations to add after `prisma migrate dev`

Create `packages/db/prisma/migrations/<ts>_constraints/migration.sql`:

```sql
-- Only one receiving wallet per org per chain
CREATE UNIQUE INDEX wallet_one_receiving ON "Wallet"("organizationId","chainId") WHERE "isReceiving" = true;

-- Money must be non-negative
ALTER TABLE "Payment" ADD CONSTRAINT payment_amount_pos CHECK ("amountUnits" > 0 AND "feeUnits" >= 0 AND "netUnits" >= 0);
ALTER TABLE "LedgerEntry" ADD CONSTRAINT ledger_amount_pos CHECK ("amountUnits" > 0);
ALTER TABLE "Invoice" ADD CONSTRAINT invoice_totals CHECK ("totalUnits" >= 0 AND "paidUnits" >= 0);

-- Ledger and audit are append-only
CREATE OR REPLACE FUNCTION forbid_mutation() RETURNS trigger AS $$
BEGIN RAISE EXCEPTION '% is append-only', TG_TABLE_NAME; END; $$ LANGUAGE plpgsql;
CREATE TRIGGER ledger_entry_immutable BEFORE UPDATE OR DELETE ON "LedgerEntry" FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER ledger_tx_immutable BEFORE UPDATE OR DELETE ON "LedgerTransaction" FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER audit_immutable BEFORE UPDATE OR DELETE ON "AuditLog" FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER payment_event_immutable BEFORE UPDATE OR DELETE ON "PaymentEvent" FOR EACH ROW EXECUTE FUNCTION forbid_mutation();

-- Every ledger transaction balances (checked at commit)
CREATE OR REPLACE FUNCTION ledger_balanced() RETURNS trigger AS $$
DECLARE d numeric; c numeric;
BEGIN
  SELECT COALESCE(SUM(CASE WHEN side='DEBIT' THEN "amountUnits" END),0),
         COALESCE(SUM(CASE WHEN side='CREDIT' THEN "amountUnits" END),0)
    INTO d, c FROM "LedgerEntry" WHERE "transactionId" = NEW."transactionId";
  IF d <> c THEN RAISE EXCEPTION 'ledger transaction % unbalanced: % vs %', NEW."transactionId", d, c; END IF;
  RETURN NULL;
END; $$ LANGUAGE plpgsql;
CREATE CONSTRAINT TRIGGER ledger_balanced_check AFTER INSERT ON "LedgerEntry"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION ledger_balanced();

-- Platform ledger accounts have organizationId NULL, and Postgres treats NULLs as distinct, so the Prisma
-- @@unique does not stop two "platform:fee_revenue" rows. This partial index does. (Added in M2.)
CREATE UNIQUE INDEX ledger_platform_account ON "LedgerAccount"("code","currency") WHERE "organizationId" IS NULL;

-- (migration 20261124130000_unmatched_and_quoted) The quote is set at creation and never overwritten.
ALTER TABLE "Payment" ADD CONSTRAINT payment_quoted_pos CHECK ("quotedAmountUnits" > 0);
CREATE OR REPLACE FUNCTION forbid_quoted_amount_change() RETURNS trigger AS $$
BEGIN RAISE EXCEPTION 'Payment.quotedAmountUnits is immutable'; END; $$ LANGUAGE plpgsql;
CREATE TRIGGER payment_quoted_amount_immutable
  BEFORE UPDATE OF "quotedAmountUnits" ON "Payment"
  FOR EACH ROW WHEN (OLD."quotedAmountUnits" IS DISTINCT FROM NEW."quotedAmountUnits")
  EXECUTE FUNCTION forbid_quoted_amount_change();
```

> **Cascade versus the immutable triggers (resolved in M2).** `forbid_mutation()` makes `LedgerEntry`, `LedgerTransaction`, `AuditLog` and `PaymentEvent` append-only. A cascading `DELETE` from `Organization` (or an optional relation's default `SET NULL`, which is an UPDATE) would try to touch those rows and fail with "is append-only". So every relation on the path from `Organization`/`User` to those tables is `onDelete: Restrict` (`Payment.organization`, `PaymentEvent.payment`, `LedgerAccount.organization`, `AuditLog.organization`, `AuditLog.actor`), and the database refuses to delete an organization that has payments, ledger accounts or audit history. That is the intended behavior: **organizations are never hard-deleted**; set `status = SUSPENDED`. Because ledger accounts are created together with the organization, in practice every organization is permanent. `packages/db/test/constraints.test.ts` proves it.
>
> `20261124120100_constraints/migration.sql` contains the statements above, including the `ledger_platform_account` index.

---

## 4. Tenant isolation

`packages/db/src/tenant.ts` exports `forOrg(client, orgId)`, which returns a Prisma client extension that injects `where: { organizationId }` (AND-ed with the caller's own filter) into every `findMany/findFirst/findUnique/update/delete/count/aggregate/groupBy` on tenant models and stamps it on `create`. Child tables without their own `organizationId` (for example `InvoiceLineItem`) are scoped through their parent relation, and a model the extension does not know is **refused** rather than passed through. Raw SQL (`$queryRaw`) is **not** scoped, so it is only used inside `packages/core` for locks and ledger posting, always keyed by an id the service has already scoped. Services **must** use `forOrg(...)`; the raw client lives in `@tidewire/db/system`, which ESLint forbids importing from `packages/core` (except `core/src/system/**` for the seed and jobs, and test files) and from `apps/web` (the web app goes through core services). The indexer/worker may use it.

---

## 4b. Databases (hosted Neon, no Docker)

- Three Neon databases: **dev** (`DATABASE_URL`), **test** (`TEST_DATABASE_URL`) and **production**. The founder pastes the dev and test connection strings into `.env` (never committed).
- The test suite **refuses to run** if `TEST_DATABASE_URL` equals `DATABASE_URL`, if either is missing, or if `NODE_ENV=production`, because tests migrate and truncate the test database. Seed and tests never touch production.
- CI uses a GitHub Actions Postgres service container instead of the founder's Neon test database, so the Node 22 and 24 matrix jobs never share one database.
- **Verify in M0:** whether Prisma migrate and pg-boss need Neon's direct (non-pooled) connection string rather than the pooled one. If so, add the matching env vars (for example a `DIRECT_URL`) to `packages/config/src/env.ts` and `.env.example`.
- Organizations, `Membership`, `Invitation` and `OrgRole` are our own tables (ADR-006); Better Auth's organization plugin is not used.

---

## 5. Seed (`pnpm db:seed`, local dev only)

- Users: `owner@tidewire.test` (OWNER), `finance@tidewire.test` (FINANCE), `admin@tidewire.test` (PLATFORM_ADMIN). The seed refuses to run when `NODE_ENV=production`. **No passwords are created in M2** (`Password123!` is not set): credentials belong to Better Auth, which arrives in M3, so the M3 seed step adds the `Account` rows with hashes produced by Better Auth. Until then these users exist but cannot sign in.
- Org "Acme Studio" with a receiving wallet = Hardhat account #1.
- 3 customers, 5 recipients (Hardhat accounts #2–#6), 4 invoices (DRAFT, SENT, OVERDUE, PAID), 2 payment links. Only public Hardhat addresses are used; no private key or mnemonic is stored.
- Ledger accounts created through the service (`ensureOrgAccounts`), not raw inserts. The PAID invoice is settled through the real state machine with a synthetic on-chain event, so its payment, `PaymentEvent` history and cash-basis ledger postings are genuine.
- Idempotent: running `pnpm db:seed` twice does nothing the second time. `packages/core/src/system/seed/seed.test.ts` runs the same seed against the TEST database.