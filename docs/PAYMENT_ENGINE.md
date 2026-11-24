# Tidewire: Payment Engine

> Code location: `packages/core/src/payments`, `packages/core/src/money`, `packages/core/src/ledger`.
> This is the most important document for correctness. Every rule here needs a unit test.

---

## 1. Money

### 1.1 Representation
```ts
// packages/core/src/money/money.ts
export type TokenSymbol = 'QUSDC';
export interface Money { units: bigint; token: TokenSymbol; decimals: 6 }

export const QUSDC_DECIMALS = 6;
export function parseAmount(input: string, decimals = 6): bigint; // "1,250.5" -> 1_250_500_000n; rejects >decimals dp, negatives, exponents, empty
export function formatAmount(units: bigint, decimals = 6, opts?: { minFraction?: number }): string; // 1_250_500_000n -> "1,250.50"
export function mulBps(units: bigint, bps: number): bigint;            // floor(units*bps/10000), mirrors Solidity
export function mulMilli(units: bigint, milli: number): bigint;        // round half up (line items)
export function sum(xs: bigint[]): bigint;
```

**Rules:**
- Never `Number()`, `parseFloat`, `toFixed` or `Math.*` on money. ESLint rule: ban `parseFloat` and `Number(` inside `packages/core/src/money|payments|ledger|invoices`.
- Amounts in API JSON are **strings of integer base units** (`"1250500000"`) plus a display string (`"1,250.50"`). Inputs from forms are decimal strings parsed with `parseAmount`.
- Fee math must match the contract **bit for bit**: `fee = amount * bps / 10000` (floor). There's a test that runs 1,000 random amounts through both `mulBps` and `router.quoteCollection` on a Hardhat node and asserts equality.

### 1.2 Invoice totals
```
lineAmount_i = roundHalfUp(quantityMilli_i * unitPrice_i / 1000)
subtotal     = Σ lineAmount_i
discount     = min(discountUnits, subtotal)          // absolute amount, not %
taxable      = subtotal − discount
tax          = roundHalfUp(taxable * taxBps / 10000)
total        = taxable + tax
```
Totals are recomputed server-side on every save; client values are display-only.

---

## 2. Payment model

See `Payment` in DATABASE_SCHEMA.md. Field meanings:

| Field | IN (invoice / link) | OUT (payout / batch line) |
|---|---|---|
| `amountUnits` | what the payer sends | what the recipient receives |
| `feeUnits` | `mulBps(amount, collectionFeeBps)` | `mulBps(amount, payoutFeeBps)` |
| `netUnits` | merchant receives = amount − fee | sender pays = amount + fee |
| `beneficiaryAddress` | org receiving wallet | recipient wallet |
| `payerAddress` | set from the chain event | org paying wallet (from the event) |

`ref` = `0x` + 32 random bytes (`crypto.randomBytes(32)`), generated server-side, unique in the DB, passed to the contract.

---

## 3. Lifecycle (state machine)

```
                      ┌─────────────── cancel ───────────────┐
                      │                                      ▼
DRAFT ──submit──► PENDING_APPROVAL ──approve──► AWAITING_FUNDING ──tx reported──► SETTLING ──event confirmed──► SETTLED_ON_CHAIN ──► COMPLETED
  │                    │ reject                    │   │                       │                              │ (H2 fiat)
  │                    ▼                           │   │ expiresAt passed      │ receipt reverted / not found ▼
  └──────────► CANCELLED ◄────── cancel ───────────┘   ▼                       ▼                     PAYOUT_PROCESSING ──provider ok──► COMPLETED
                                                    EXPIRED                  FAILED                         │ provider failed
                                                                                                            ▼
Any state with a mismatched chain event ──► UNDER_REVIEW (admin resolves)                                FAILED / REFUNDED
```

### 3.1 Transition table (implement as data, not scattered `if`s)

| From | To | Trigger | Source | Guard |
|---|---|---|---|---|
| DRAFT | PENDING_APPROVAL | `submit` | USER | OUT and amount ≥ org threshold |
| DRAFT | AWAITING_FUNDING | `submit` | USER | no approval needed |
| PENDING_APPROVAL | AWAITING_FUNDING | `approve` | USER | approver ≠ requester, role ∈ {OWNER, ADMIN} |
| PENDING_APPROVAL | CANCELLED | `reject` | USER | same as above |
| AWAITING_FUNDING | SETTLING | `reportTx(hash)` | USER/PUBLIC | hash format valid; not already set |
| AWAITING_FUNDING | EXPIRED | `expire` | SYSTEM | `now > expiresAt` |
| AWAITING_FUNDING, SETTLING | SETTLED_ON_CHAIN | `chainSettled(event)` | INDEXER | event matches (see 3.3) |
| SETTLING | FAILED | `txFailed` | RECONCILER | receipt status = reverted, or not found after 30 min |
| SETTLED_ON_CHAIN | COMPLETED | `complete` | SYSTEM | `payoutMethod ∈ {null, WALLET}` → immediate, same DB tx |
| SETTLED_ON_CHAIN | PAYOUT_PROCESSING | `providerInitiated` | PROVIDER | H2 only |
| PAYOUT_PROCESSING | COMPLETED / FAILED | webhook | PROVIDER | signature verified, H2 only |
| DRAFT, PENDING_APPROVAL, AWAITING_FUNDING | CANCELLED | `cancel` | USER | |
| * | UNDER_REVIEW | `mismatch` | INDEXER | event ref matches but amount/token/beneficiary differs |

Every transition: (1) runs in a DB transaction with `SELECT … FOR UPDATE` on the payment row, (2) checks `from` is allowed, (3) writes a `PaymentEvent`, (4) writes an `AuditLog` for USER/ADMIN sources, (5) enqueues notifications **after commit** (outbox pattern: insert a `pg-boss` job inside the same transaction).

A transition that doesn't match the table throws `InvalidTransitionError`, **except** `chainSettled` on a payment already `SETTLED_ON_CHAIN`/`COMPLETED` with the same `txHash`+`logIndex`, which is a **no-op** (idempotent replay).

### 3.2 The completion rule
- **Wallet delivery** (all of H0): the recipient's wallet holding the tokens *is* final delivery, so `SETTLED_ON_CHAIN → COMPLETED` happens immediately.
- **Fiat delivery** (H2): `COMPLETED` **only** after a verified provider webhook confirms the bank or mobile-money payout. A chain confirmation alone never completes a fiat payout. A unit test asserts this.

### 3.3 Matching a chain event to a payment
For `PaymentSettled(ref, payer, merchant, token, amount, fee)`:
1. Find the payment by `ref`. Not found → store the `ChainEvent` with `error='unknown_ref'` (someone used the router directly; harmless).
2. Assert `chainId`, `token == payment.tokenAddress`, `merchant == payment.beneficiaryAddress`, `amount == payment.amountUnits`. Any mismatch → `UNDER_REVIEW` with `failureCode='settlement_mismatch'` and a details diff.
3. Set `payerAddress`, `txHash`, `blockNumber`, `logIndex`, `settledAt = blockTime`, `feeUnits = event.fee` (the on-chain fee is the truth), `netUnits = amount − fee`.
4. Post the ledger transaction (§5), update the parent invoice/link, then complete.

For `PayoutSettled(ref, sender, recipient, token, amount, fee, batchRef)` the same applies with `recipient == beneficiaryAddress`, plus `sender` must be one of the org's verified wallets. If not → `UNDER_REVIEW` (`unexpected_sender`).

For `BatchSettled` → mark the batch `COMPLETED` once every line payment is `COMPLETED`; if the counts differ → batch `FAILED` + alert.

### 3.4 Parent updates
- **Invoice:** `paidUnits += amount`. If `paidUnits >= totalUnits` → `PAID` (`paidAt`); else if `> 0` → `PARTIALLY_PAID`. An overpayment is recorded as is, with a notification flag.
- **Payment link:** `paymentsCount += 1`; if `singleUse` → `PAID`. If it's linked to an invoice, apply the invoice rule too.
- **Batch:** see above.

---

## 4. Creating payment intents

### 4.1 Public checkout (invoice / link)
`POST /api/v1/public/checkout/{invoice|link}/{id}/intent` (see API_SPECIFICATION.md):
1. Load the invoice/link; reject if cancelled, paid, expired or disabled; reject if the org is suspended or has no receiving wallet.
2. Amount = `invoice.totalUnits − invoice.paidUnits` (or `link.amountUnits`).
3. Reuse an existing `AWAITING_FUNDING` intent for the same parent created in the last 30 min if the amount is unchanged (prevents ref spam); otherwise create a new one with `expiresAt = now + 30 min`.
4. Return `{ paymentId, ref, chainId, router, token, amountUnits, feeUnits, merchantReceivesUnits, merchant }`. The client builds the `approve` + `pay` txs from these values only.
5. Rate limit: 20 intents/hour per IP per parent.

### 4.2 Business payout
`POST /api/v1/payments` (OUT): validate recipient (belongs to org, not archived), amount > 0, fee quote from contract config (cached 60s from `payoutFeeBps()`), approval rule → `PENDING_APPROVAL` or `AWAITING_FUNDING` (`expiresAt = now + 24h`).

### 4.3 Reporting a transaction
`POST /api/v1/payments/{id}/submitted { txHash }` and the public equivalent. The server checks the hash format and that no other payment has the same `txHash` with the same ref, then moves to `SETTLING` and enqueues `reconcile-payment` in 60s. **The server never trusts this beyond "something was submitted".**

---

## 5. Ledger (double entry)

All amounts are in QUSDC units. Accounts are created lazily per org.

| Code | Owner | Normal side | Meaning |
|---|---|---|---|
| `org:wallet_clearing` | org | DEBIT | Value delivered to the org's own wallets (an asset we track, not custody) |
| `org:receivables` | org | DEBIT | Invoiced, unpaid |
| `org:revenue_collected` | org | CREDIT | Gross collections |
| `org:payouts_sent` | org | DEBIT | Paid to recipients |
| `org:fees_paid` | org | DEBIT | Tidewire fees borne by the org |
| `platform:fee_revenue` | platform | CREDIT | Tidewire fee income |
| `platform:fee_clearing` | platform | DEBIT | Fees received in the treasury wallet |
| `external:counterparty` | platform | CREDIT | Value from/to outside parties |

**Postings (one `LedgerTransaction` each, idempotency key in brackets):**

IN settlement, amount A, fee F `[payment:{id}:settle]`:
```
DR org:wallet_clearing        A − F
DR org:fees_paid              F
CR external:counterparty      A
DR platform:fee_clearing      F
CR platform:fee_revenue       F
```
(Balanced: debits A+F, credits A+F.)

OUT settlement, amount A, fee F `[payment:{id}:settle]`:
```
DR org:payouts_sent           A
DR org:fees_paid              F
CR org:wallet_clearing        A + F
DR platform:fee_clearing      F
CR platform:fee_revenue       F
```
(Balanced: debits A+2F, credits A+2F.)

Invoice issued (on `SENT`) `[invoice:{id}:issue]`: `DR org:receivables T / CR org:revenue_collected T`.
On invoice payment, additionally `[payment:{id}:ar]`: `DR external:counterparty A / CR org:receivables A` (clears the receivable against the counterparty credit above).

Invoice cancelled after being sent `[invoice:{id}:cancel]`: reverse the unpaid portion.

The DB trigger rejects unbalanced transactions. `ledger.post()` also checks balance before inserting and throws `UnbalancedLedgerError`.

**Reconciliation job (daily):** for each org wallet, compare the Σ of on-chain `PaymentSettled`/`PayoutSettled` values from `ChainEvent` against the ledger account movements over the same block range; differences produce an admin alert. (We do not reconcile total wallet balances, since users move funds outside Tidewire.)

---

## 6. Idempotency

1. **HTTP:** `Idempotency-Key` header (UUID) is required on all POSTs that create payments, batches, invoices or links, and optional elsewhere. Stored in `IdempotencyKey(scope,key)` with a request hash. Same key + same hash → replay the stored response. Same key + different hash → `422 idempotency_key_reused`. A concurrent duplicate → `409 request_in_progress` (lock 30s).
2. **Chain:** the contract rejects identical (ref, beneficiary, token, amount[, sender]) payments. A ref is single-use in the DB (`@unique`).
3. **Indexer:** `ChainEvent @@unique([chainId, txHash, logIndex])` + no-op replays.
4. **Ledger:** `LedgerTransaction.idempotencyKey @unique`.
5. **Jobs:** pg-boss `singletonKey` per entity for emails and reconcile jobs.

---

## 7. Background jobs (worker)

| Job | Schedule | Action |
|---|---|---|
| `indexer.tick` | every 3s (loop) | see SYSTEM_ARCHITECTURE.md §6 |
| `reconcile-payment` | 60s after submit, then every 5 min until terminal | fetch receipt; revert → FAILED; missing 30 min → FAILED `tx_not_found` |
| `expire-intents` | every 1 min | AWAITING_FUNDING past `expiresAt` → EXPIRED |
| `expire-links` | every 5 min | ACTIVE links past `expiresAt` → EXPIRED |
| `invoice-overdue` | hourly | SENT/VIEWED/PARTIALLY_PAID past `dueDate` → OVERDUE + notify |
| `notify` | on event | write Notification, send email (Resend) |
| `ledger-reconcile` | daily 02:00 UTC | §5 |
| `idempotency-gc` | daily | delete keys older than 7 days |

---

## 8. Provider abstraction (for H2)

```ts
export interface PayoutProvider {
  readonly id: string;
  capabilities(): Promise<ProviderCapabilities>; // declared from the signed contract/docs, never assumed
  quote(req: QuoteRequest): Promise<ProviderQuote>;
  initiate(req: ProviderPayoutRequest, idempotencyKey: string): Promise<{ providerRef: string }>;
  getStatus(providerRef: string): Promise<ProviderStatus>;
  verifyWebhook(headers: Headers, rawBody: string): ProviderWebhookEvent; // throws on bad signature/timestamp
  refund?(providerRef: string, reason: string): Promise<void>;
}
```
H0 registers exactly one provider, `onchain_wallet`, whose `initiate` is a no-op (the user signs on chain) and whose status comes from the indexer. Webhook route `POST /api/v1/webhooks/{providerId}` exists, verifies the signature, stores raw events, and returns `404` for unknown providers.

---

## 9. Tests that must exist

- `money.test.ts`: parse/format round-trips; rejects `1e3`, `-1`, `1.0000001`; `mulBps` matches the contract on 1,000 random values (integration).
- `invoice-totals.test.ts`: rounding cases, discount > subtotal, 0% tax.
- `state-machine.test.ts`: every allowed transition, every disallowed one throws, idempotent replay is a no-op, approver ≠ requester.
- `matching.test.ts`: amount/token/beneficiary/sender mismatch → UNDER_REVIEW; unknown ref is stored, not thrown.
- `ledger.test.ts`: every posting balances; unbalanced throws; the DB trigger rejects an unbalanced insert (integration).
- `completion-rule.test.ts`: a BANK_TRANSFER payout never reaches COMPLETED from a chain event.
- `idempotency.test.ts`: replay, conflicting reuse, concurrent duplicate.