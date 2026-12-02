<p align="center"><img src="docs/design/readme-hero.png" alt="Tidewire: Get paid across borders" width="100%"></p>

# Tidewire

**A borderless stablecoin payments platform on QIE.**

Invoice anyone, anywhere, and get paid in QUSDC on QIE, with every fee shown before you confirm.

Cross-border payments are slow, costly and opaque: days of waiting, a slice lost to wire fees and hidden markups, and no clear answer to "has it arrived?". Tidewire is a non-custodial payments app on QIE Mainnet. A business creates an invoice or a payment link, the client pays from their own wallet in QUSDC, and the router contract moves the money straight to the merchant while taking a fee shown up front. A person can also hold, send, receive and swap QUSDC and QIE from an Individual account. Tidewire marks a payment paid only when the chain says so.

> **Verified means** QIE Mainnet confirmed it, not the server and not the browser. A payment becomes Completed only when the router's own event (`PaymentSettled` or `PayoutSettled`), read from a block with at least 3 confirmations, matches what Tidewire recorded for that payment's unique reference: the token, the amount and the recipient (for payouts, the sender must also be one of the organisation's verified wallets). Two code paths may apply that event, and both go through the same function and the same state machine: the indexer, and the fast confirmation, where the server re-reads the receipt and the router logs itself. A transaction ID reported by the browser moves a payment to Confirming on QIE at most and never completes it. See `applyChainEvent` in [packages/core/src/payments/apply-event.ts](packages/core/src/payments/apply-event.ts) and `confirmTxFromChain` in [packages/core/src/sync/confirm.ts](packages/core/src/sync/confirm.ts).

**Live app** https://tidewirepay.xyz · **Repository** https://github.com/Fastlanexbt/Tidewire

**Watch the demo:** [Watch the 2-minute demo](https://youtu.be/mX_1PxnHqxY)

## Contents

- [Try it in 2 minutes](#try-it-in-2-minutes)
- [Screens](#screens)
- [The problem](#the-problem)
- [What Tidewire does](#what-tidewire-does)
- [How it works](#how-it-works)
- [Architecture](#architecture)
- [Core components](#core-components)
- [The payment lifecycle](#the-payment-lifecycle)
- [What the Tidewire server does and never does](#what-the-tidewire-server-does-and-never-does)
- [What QIE provides](#what-qie-provides)
- [Current status](#current-status)
- [Mainnet evidence](#mainnet-evidence)
- [Safety and tests](#safety-and-tests)
- [Known limitations](#known-limitations)
- [Quick start](#quick-start)
- [Environment variables](#environment-variables)
- [Repository layout](#repository-layout)
- [Roadmap](#roadmap)
- [Built for QIE Hackathon 3.0](#built-for-qie-hackathon-30)
- [License](#license)

## Try it in 2 minutes

**Start (the same for both paths).** Open https://tidewirepay.xyz and press **Get started**. Enter your email, then the six-digit code we send you, and choose **Individual** or **Business**. There is no password and no seed phrase to start. The code email can land in spam the first time: if it does not arrive within a minute, look there and mark it as not spam.

**A wallet.** Both of these work, and you can start with either:
- **Create a wallet in the browser** ("Create a wallet for me" in the wallet menu). It has 12 recovery words, encrypted on your device with a passcode; the keys never leave it.
- **Connect QIE Wallet (listed first) or any EVM wallet** (MetaMask, Rabby, Coinbase Wallet and others). If the wallet is on another network, the app asks it to switch to QIE Mainnet.

Use a few cents of real QUSDC and a little QIE for network fees: Tidewire runs only on QIE Mainnet.

**(a) Individual: five minutes of everyday money**

| Do | See |
|---|---|
| 1. **Home** | Your @handle, the wallet chip, your QIE and QUSDC balances with a dollar total, and your recent activity |
| 2. **Receive** | Your address with a QR code to receive money, or **Request payment** to make a payment link for an amount |
| 3. **Swap**: QIE to QUSDC (the flip button swaps back) | A QIEDEX price, the minimum you receive and the fee shown before anything is signed; the balances update when it confirms |
| 4. **Send**: to a wallet address or an @handle | The amount and the fee first, then **Confirming on QIE (0/3 … 2/3)**, then **Payment completed.** |
| 5. **History** | Everything you sent, received or requested; a row that says Confirming turns Completed on its own, and a failed one says why |

**(b) Business: from invoice to receipt**

| Do | See |
|---|---|
| 1. Choose **Business** at sign-up, name the business, and connect or create the wallet that receives money | The dashboard, with a short checklist |
| 2. **Invoices**, then **New invoice**: add a customer, a description and a unit price, then **Create and send** | The invoice in the list as Sent, with its public link |
| 3. Open the public link (`/i/...`) in another browser profile with a **different wallet** (the checkout refuses a payment from the merchant's own wallet) | The invoice, the fee breakdown, and **Check before you sign** with the token address, amount, network and recipient |
| 4. **Connect a wallet**, press **Pay**, approve the exact amount, then confirm the payment | **Confirming on QIE** with a progress bar, then **Payment received.** |
| 5. Press **View your receipt** | The receipt with the **Verified on QIE** stamp, the exact fee, and a Transaction ID that links to the QIE explorer |

## Screens

Two images of the public pages are kept here: the evidence log and the "how it's built" page. They were captured on 28 Nov 2026 and the live pages may have changed since.

| | |
|---|---|
| <img src="docs/design/readme-evidence.png" alt="Evidence log: the router and the first mainnet payments" width="100%"> **Evidence log**: the router and mainnet payments with explorer links | <img src="docs/design/readme-docs.png" alt="How it is built: the pieces and how a payment is confirmed" width="100%"> **How it's built**: the pieces and how a payment is confirmed |

**Screenshots not in the repository yet** (they are not claimed above): the landing page as it is now (the old "How it works" and "Features" captures show the earlier four-step copy and were removed from this page), the email-code sign-in, Individual Home, Receive, Swap, Send and History, the browser-wallet dialogs, the Business dashboard, and the checkout with its confirmation progress. The live site shows all of them.

## The problem

- A freelancer in one country waits days, and loses a large slice in fees, to be paid by a client in another.
- A small business paying people in several countries juggles banks, apps and spreadsheets, and cannot see what is paid and what is not.
- Crypto is fast and cheap, but long wallet addresses, fee tokens and "which network?" questions put normal users off, and scammers use that confusion.

## What Tidewire does

| Principle | What it means |
|---|---|
| Non-custodial | Keys never leave the user's device. Money goes from the payer's wallet to the merchant's wallet through the router contract in one transaction; the router keeps no balance between transactions, and the app holds no private key. A person with no wallet can create one in their own browser (12 recovery words, encrypted on the device with a passcode; they can back it up, import it on another device and lock it); the server only ever learns the public address. |
| Fees shown before you confirm | Every checkout shows the amount, the Tidewire fee and what the merchant receives before the wallet is asked to sign. Published fees: 0.50% on invoices and payment links (taken from what the merchant receives), 0% on payouts, and a hard cap of 1.00% written into the contract. |
| Paid only on chain proof | Status comes from the router's own event, applied by the indexer or by the server's fast confirmation (which re-reads the receipt and logs itself and waits 3 confirmations), never from a browser report. |
| QUSDC settlement | Every invoice, link and payout settles in QUSDC on QIE Mainnet (chain 1990). Amounts are whole base units end to end, never floating point. |
| Checked before you sign | The token, amount, network and recipient come from the server and are checked again in the browser before the wallet is asked to sign. |
| Invoices and payment links | Invoices with a public pay page, a QR code and a PDF; single-use and reusable payment links. |
| Batch payouts | Pay up to 200 recipients in one transaction from a CSV upload; the batch settles all or nothing. |
| Pay with QIE | A payer who holds QIE but not enough QUSDC swaps for exactly the missing QUSDC on QIEDEX, then pays. The merchant still receives exact QUSDC. |
| Account types | Sign-up offers **Business** (invoices, links, payouts, recipients, dashboard) and **Individual** (Home, Send, Receive, Swap and History). |
| Individual account | **Home**: balances in QIE and QUSDC with a dollar total. **Send** to a wallet address or an @handle. **Receive** at your address (with a QR code) or with a payment request. **Swap** QIE and QUSDC in both directions through QIEDEX, with the minimum received and the fee shown first. **History** of everything sent, received and requested, with its live status. |
| Sign-in | One email-code screen (a six-digit code, valid for 10 minutes, sent by Resend): no password and no seed phrase to start. A wallet is connected or created afterwards. "Continue with QIE Wallet" (a signed message) works for an account that has that wallet linked, and a password sign-in remains at `/login/password`. |
| Wallets | QIE Wallet (listed first) or any EVM wallet, or the browser wallet. A wallet on another network is asked to switch to QIE Mainnet, once, automatically. |
| Live status | While a payment confirms, the screens show "Confirming on QIE (n/3)" and turn Completed by themselves; History and Home check their Confirming rows every 4 seconds and stop when none is left. |

## How it works

A month of use:

1. **Day 1.** A business signs up with an email and a six-digit code, chooses Business, and connects (or creates in the browser) and verifies its receiving wallet by signing a short message.
2. **Week 1.** It sends its first invoice. The client gets an email with a link, opens the pay page, sees the fee breakdown and the checks, and pays from their own wallet. The invoice turns Paid and a receipt exists.
3. **Week 2.** It creates a reusable payment link with a QR code for a recurring service, and a single-use link for a one-off job.
4. **Week 3.** It adds recipients and sends a payout to a contractor; the sender wallet must be one of the organisation's verified wallets, and the fee for a payout is 0%.
5. **Week 4.** It uploads a CSV to pay a whole team in one transaction. Rows are validated before anything is signed, and the batch settles all or nothing.
6. **Month end.** The dashboard shows collected, paid out and fees for 7, 30 or 90 days, outstanding invoices and recent activity; payments export as CSV; every receipt links to its transaction on the QIE explorer.

**Diagram 1: system architecture**

```mermaid
flowchart LR
    Payer[Payer browser] --> App[Tidewire app and API on Vercel]
    Merchant[Merchant browser] --> App
    Payer --> Wallet[QIE Wallet, any EVM wallet or the browser wallet]
    Merchant --> Wallet
    Wallet -->|signed transactions| Router[TidewireRouter on QIE Mainnet]
    Router -->|moves QUSDC and the fee| Token[QUSDC token]
    App --> DB[(Neon Postgres ledger)]
    App --> Mail[Email by Resend or SMTP]
    App -->|quotes and swap plans| Dex[QIEDEX]
    App --> Sync[syncOnce indexer]
    App --> Fast[Fast confirmation]
    Sync -->|reads router events| Router
    Fast -->|re-reads the receipt and router logs| Router
    Sync -->|applies confirmed events| DB
    Fast -->|applies the same events| DB
```

**Diagram 2: paying an invoice**

```mermaid
sequenceDiagram
    autonumber
    participant M as Merchant
    participant A as Tidewire app
    participant P as Payer
    participant W as Wallet
    participant R as TidewireRouter
    participant S as Indexer or fast confirmation
    participant D as Database
    M->>A: Create and send the invoice
    A-->>P: Email with the public pay link
    P->>A: Open the public pay page
    A-->>P: Fee breakdown and checks before signing
    P->>A: Press Pay
    A->>D: Create the payment with its unique reference
    A-->>P: Router, token, merchant and exact amount
    P->>W: Approve exactly the amount
    P->>W: Call pay on the router
    W->>R: Transaction
    R-->>R: Send the amount less the fee to the merchant and the fee to the fee recipient
    P->>A: Report the Transaction ID
    A->>D: Status becomes SETTLING at most
    P->>A: Ask where the transaction is (every 2 seconds)
    A->>R: The server reads the receipt and the router logs itself
    A-->>P: Confirming on QIE, 0 to 2 of 3
    S->>R: Read the event once it is 3 blocks deep
    S->>D: applyChainEvent matches token, amount and recipient
    D-->>A: Payment COMPLETED, invoice PAID, ledger posted
    A-->>P: Payment received, receipt Verified on QIE
```

**Diagram 3: Pay with QIE through QIEDEX**

```mermaid
flowchart TD
    A[Payer holds less QUSDC than the amount] --> B[Checkout offers Pay with QIE]
    B --> C[Server asks QIEDEX for an exact output quote of the missing QUSDC]
    C --> D{Price impact at most 3 percent and the route is the expected one}
    D -->|no| E[Offer withdrawn and the payer is told to pay in QUSDC]
    D -->|yes| F[Payer signs one swap of QIE for exactly the missing QUSDC]
    F --> G[QUSDC arrives in the payer own wallet and unspent QIE is refunded]
    G --> H[Payer approves exactly the amount and calls pay on the router]
    H --> I[Merchant receives exact QUSDC through the normal settlement]
```

## Architecture

| Layer | Responsibility | Location |
|---|---|---|
| Web app and API | Pages, route handlers, auth, public checkout and receipts, the sync endpoint and health | [apps/web](apps/web) |
| Domain core | Money, payments and the state machine, ledger, invoices, links, batches, wallets, the indexer and `syncOnce` | [packages/core](packages/core) |
| Database | Prisma schema, migrations, the immutability triggers, tenant scoping | [packages/db](packages/db) |
| Chain access | viem clients, the router ABI, deployment addresses, the QIEDEX client, explorer links | [packages/chain](packages/chain) |
| Contracts | `TidewireRouter.sol`, its tests and the deploy and verify scripts | [packages/contracts](packages/contracts) |
| Email | React Email templates and the console, Resend and SMTP transports | [packages/email](packages/email) |
| Configuration | Environment validation, chain constants, shared lint and format settings | [packages/config](packages/config) |
| Local worker | The same indexer and jobs as a long-running process for local development | [apps/worker](apps/worker) |
| Scripts | Smoke test, evidence check, browser checks, production migration helper | [scripts](scripts) |

**Diagram 4: trust boundary**

```mermaid
flowchart LR
    subgraph Yours[In the browser and your wallet]
        K[Private keys]
        S[Approval and signature of every payment]
    end
    subgraph Server[On the Tidewire server and database]
        R[Invoices links recipients and ledger]
        Q[Payment requests with token amount and recipient]
        N[No private key and no signing]
    end
    subgraph Chain[Decided on QIE Mainnet]
        T[Router moves QUSDC and the fee in one transaction]
        U[Fee cap of one percent and one settlement per payment]
    end
    Yours -->|sends the signed transaction| Chain
    Server -->|reads confirmed router events| Chain
    Chain -->|the event decides paid| Server
```

## Core components

| Component | What it does | Where |
|---|---|---|
| TidewireRouter | Settles `pay`, `payout` and `batchPayout` in one transaction: sends the amount to the merchant or recipient and the fee to the fee recipient, keeps no balance, accepts only allowed tokens (QUSDC), rejects a second settlement of the same payment, caps the fee at 1% (`MAX_FEE_BPS`), allows up to 200 lines per batch (`MAX_BATCH_SIZE`), and is owned by a separate wallet (Ownable2Step) with pause and re-entrancy guards. | [packages/contracts/contracts/TidewireRouter.sol](packages/contracts/contracts/TidewireRouter.sol) |
| Indexer and `syncOnce` | Reads router logs from a saved cursor up to the chain head minus 3 confirmations and applies them. One bounded pass takes a database lease, indexes, reconciles and expires, records a `SyncRun` row and releases the lease. The same indexer class runs in the local worker. | [packages/core/src/sync](packages/core/src/sync) |
| Fast confirmation | `POST /api/v1/payments/{id}/confirm` (and the batch and public checkout versions). The browser sends nothing it could lie with: the server reads the reported transaction's receipt and the router's own logs, reports "n of 3" until the transaction is 3 blocks deep (the indexer's rule: it never completes earlier), keeps only that transaction's router events and applies them through `applyBlockEvents`, the indexer's entry point. A reverted receipt goes to the reconciler (FAILED, reason `reverted`); a transaction with no router event applies nothing. It is idempotent with the indexer. A test fails if any other code path applies router events. | [packages/core/src/sync/confirm.ts](packages/core/src/sync/confirm.ts) |
| applyChainEvent | The entry point for a router event, used by the indexer and the fast confirmation and nothing else: records it, finds the payment by reference, and decides: exact match settles; a different amount, token, recipient or sender is recorded without changing the status; an event for an expired, failed or cancelled payment goes to review (UNDER_REVIEW); the same event twice changes nothing. | [packages/core/src/payments/apply-event.ts](packages/core/src/payments/apply-event.ts) |
| State machine | Every status change is a row in one transition table with a guard and the actor allowed to make it; nothing else writes a payment status (a test enforces it). | [packages/core/src/payments](packages/core/src/payments) |
| Ledger and guards | Double-entry ledger in whole base units. The database rejects an unbalanced entry and forbids updating or deleting ledger, audit and payment-event rows. | [packages/db/prisma/migrations](packages/db/prisma/migrations) |
| Checkout | Public pay pages for invoices (`/i/...`) and links (`/p/...`): the fee breakdown, **Check before you sign**, exact-amount approval, live status. | [apps/web/components/checkout](apps/web/components/checkout) |
| Pay with QIE | Plans an exact-output QIEDEX swap of native QIE for the missing QUSDC into the payer's own wallet, verifies the route and the calldata, and refuses above 3% price impact. | [packages/core/src/dex/pay-with-qie.ts](packages/core/src/dex/pay-with-qie.ts) |
| Email-code sign-in | A six-digit code (hashed in the database, valid for 10 minutes, 5 attempts) sent by Resend; sending is limited to 5 per email and 20 per IP address per hour. A new email finishes at `/start`, where the person chooses Individual or Business. | [apps/web/lib/auth](apps/web/lib/auth) |
| Wallet sign-in | "Continue with QIE Wallet": the server issues an EIP-4361 style message with a single-use nonce valid for 10 minutes; the wallet signs it; the server rebuilds the text, verifies the signature and opens a session for an account that has that wallet linked. | [packages/core/src/wallets/challenge.ts](packages/core/src/wallets/challenge.ts) |
| Browser wallet | A wallet created in the person's own browser: 12 recovery words, encrypted with a passcode (PBKDF2 and AES-GCM) and kept only as an encrypted blob on the device; create, back up, import and lock. It signs through the same wallet connection as QIE Wallet. The server only learns the public address. | [apps/web/lib/wallet/local](apps/web/lib/wallet/local) |
| One wallet connection | `useWalletConnection()` is the only place the app reads the connected wallet, for the chip, the balance card, Send, Receive, Swap, History, the Business pages and the public pay pages; a wallet on the wrong network is asked once to switch to QIE Mainnet. | [apps/web/lib/wallet/use-wallet-connection.ts](apps/web/lib/wallet/use-wallet-connection.ts) |
| Receipts | A public receipt page and PDF per completed payment, with the **Verified on QIE** stamp and a link to the transaction on the explorer. | [apps/web/app/r](apps/web/app/r) |
| Health | `GET /api/health`: database reachable, cursor block, head block, lag, time of the last successful sync, a freshness flag and the commit. | [apps/web/app/api/health/route.ts](apps/web/app/api/health/route.ts) |

## The payment lifecycle

| Status | What it means |
|---|---|
| `DRAFT` | The payment exists but has not been opened for payment. |
| `AWAITING_FUNDING` | Open for payment; the router has not settled it yet. |
| `SETTLING` | The browser reported a transaction. Shown as **Confirming on QIE** (with "n of 3" once the server sees it mined). A hint only: a reported hash alone never completes a payment. |
| `SETTLED_ON_CHAIN` | The indexer, or the fast confirmation, matched a router event that is 3 blocks deep to this payment. |
| `COMPLETED` | Settled on chain and recorded in the ledger. The invoice is marked Paid. |
| `EXPIRED` | Nobody paid in time. |
| `FAILED` | The reported transaction reverted or never appeared (after 30 minutes). |
| `CANCELLED` | Cancelled before settlement. |
| `UNDER_REVIEW` | Money moved in a way that needs a person: a late settlement of an expired, failed or cancelled payment, or a payment that ended after a transfer that did not match. An admin accepts it with a written reason or marks it failed. |

**Diagram 5: payment status**

```mermaid
stateDiagram-v2
    [*] --> DRAFT
    DRAFT --> AWAITING_FUNDING : submitted
    AWAITING_FUNDING --> SETTLING : browser reports a Transaction ID
    AWAITING_FUNDING --> SETTLED_ON_CHAIN : indexer or fast confirmation matches the router event
    SETTLING --> SETTLED_ON_CHAIN : indexer or fast confirmation matches the router event
    SETTLED_ON_CHAIN --> COMPLETED : ledger posted
    AWAITING_FUNDING --> EXPIRED : time ran out
    SETTLING --> FAILED : transaction reverted or never appeared
    DRAFT --> CANCELLED : cancelled
    AWAITING_FUNDING --> CANCELLED : cancelled
    EXPIRED --> UNDER_REVIEW : late settlement
    FAILED --> UNDER_REVIEW : late settlement
    CANCELLED --> UNDER_REVIEW : late settlement
    AWAITING_FUNDING --> UNDER_REVIEW : expired after a transfer that did not match
    SETTLING --> UNDER_REVIEW : reported transaction failed after a transfer that did not match
    UNDER_REVIEW --> SETTLED_ON_CHAIN : accepted by an admin with a reason
    UNDER_REVIEW --> FAILED : marked failed by an admin with a reason
    COMPLETED --> [*]
```

A transfer that does not match (wrong amount, token, recipient or sender) is recorded but never changes the status, so nobody can freeze a payment by sending a tiny transfer with its reference; a later matching event settles it normally.

**The fast-confirm path.** So that a person does not wait for the next sync, the screens ask the server where the transaction is. The server re-reads the receipt and the router's logs itself, waits for `CONFIRMATIONS=3` blocks (the indexer's own rule; before that it only reports how far along it is), and applies the transaction's router events through `applyBlockEvents` and the same state machine as the indexer. A reverted receipt fails the payment with the reason `reverted`. It is idempotent with the indexer (an event is stored once per transaction and log index, and a settled payment ignores a repeat), so nothing is counted twice, whichever gets there first. A client-reported hash alone never completes a payment.

**Diagram 6: sync and indexer**

```mermaid
flowchart TD
    F1[Fast confirmation every 2 seconds from the Send, batch and checkout screens, every 4 seconds from History and Home] --> FC[Read the receipt and router logs, wait 3 blocks, apply the same events]
    FC --> A
    T2[Background sync after an app page loads when the last sync is over 20 seconds old] --> L
    T3[Daily Vercel cron] --> E1[api internal sync with the secret]
    T4[GitHub Actions workflow, scheduled every 15 minutes but not guaranteed] --> E1
    E1 --> L
    L{Take the database lease} -->|held or too soon| X[Skip]
    L -->|acquired| O[syncOnce reads router logs from the saved cursor to head minus 3 confirmations]
    O --> A[applyChainEvent applies each confirmed event in one transaction with the cursor]
    A --> P[Reconcile stuck payments and expire old ones]
    P --> R[Write a SyncRun record and release the lease]
    R --> H[api health shows cursor head lag last sync and freshness]
```

## What the Tidewire server does and never does

| Does | Never does |
|---|---|
| Creates invoices, payment links and payment requests, and keeps the records and the ledger | Holds, stores or uses a private key or seed phrase: none of the production variables is a wallet key |
| Shows the fee breakdown and the checks before the wallet is asked to sign | Moves funds: every payment is signed in the payer's wallet and executed by the router contract |
| Reads QIE and marks a payment complete once the router's event is 3 blocks deep and matches: the indexer reads it, and the fast confirmation re-reads the receipt and the logs itself | Decides who is paid or how much: the signed transaction carries the recipient and amount, and a mismatch is recorded rather than settled |
| Sends the sign-in codes and the invoice and password-reset emails | Marks a payment complete on a browser's say-so: a reported Transaction ID moves it to Confirming on QIE at most, and the confirmation endpoint takes nothing from the browser but the click |
| Records every settlement as a balanced double-entry ledger entry | Edits or deletes ledger, audit or payment-event rows: the database forbids it |
| Refuses a payment from the merchant's own receiving wallet | Writes secrets, session tokens or signatures to its logs |

## What QIE provides

| QIE piece | What Tidewire uses it for |
|---|---|
| QIE Mainnet (chain 1990) | Where every payment settles, through `TidewireRouter` at `0x30043743De382d54f03eA36236305ca06240F52d` (deployed in block 12188993). |
| QUSDC (`0x3F43DA82eC9A4f5285F10FaF1F26EcA7319E5DA5`, 6 decimals) | The settlement token; the only token the router allows. |
| QIE Wallet | Listed first among the wallets the browser announces (EIP-6963, `me.qiewallet`); signs payments and the sign-in message. MetaMask and any other EVM wallet work the same way. |
| QIEDEX | The exact-output swap behind Pay with QIE, and the exact-input swap of the Swap page (QIE to QUSDC and back), through its API at https://api.dex.qie.digital and its router. |
| QIE explorer | https://mainnet.qie.digital: every receipt and the evidence log link to transactions and to the verified router source. |

## Current status

| Surface | Status | Detail |
|---|---|---|
| Web app | Live | https://tidewirepay.xyz on Vercel, region `iad1` |
| TidewireRouter | Live | QIE Mainnet; source verified on the explorer (checked on 2 Dec 2026: fully verified, Solidity 0.8.24, optimizer 200 runs, identical to [TidewireRouter.sol](packages/contracts/contracts/TidewireRouter.sol)) |
| Sign up and sign in | Live | One email-code screen (six digits, sent by Resend), no password to start; "Continue with QIE Wallet" and a password sign-in remain as options |
| Invoices and public pay pages | Live | Create, send by email, QR code, PDF, pay page |
| Payment links | Live | Single-use and reusable, with their own pay page |
| Pay with QIE | Live | Exact-output QIEDEX swap, up to 3% price impact, on invoices and payment links |
| Payouts and batch payouts | Live | Single payouts and CSV batches of up to 200 lines in one transaction |
| Recipients | Live | Saved wallets with verification |
| Dashboard | Live | Balances, collected, paid out, fees, volume chart, outstanding invoices, recent activity |
| Receipts | Live | Public page, PDF and print, with the **Verified on QIE** stamp |
| Individual accounts | Live | Home (balances in QIE and QUSDC), Send (address or @handle), Receive (address with QR code, or a payment request), Swap (QIE and QUSDC both ways through QIEDEX), History with live status |
| Browser wallet | Live | Create in the browser, back up the recovery phrase, import, lock; keys stay on the device |
| Live status | Live | The fast confirmation (the server re-reads the receipt and logs, waits 3 blocks) on Send, batches and the checkout; History and Home check Confirming rows every 4 seconds; a failed payment says why |
| Payment sync | Live | `syncOnce` behind `/api/internal/sync` (GitHub workflow and a daily Vercel cron, both best effort), and in the background when an app page loads and the last sync is over 20 seconds old; results in `/api/health` |
| Email | Live | Sign-in codes and invoice emails through Resend from the `tidewirepay.xyz` sender; the SMTP transport remains as a fallback |
| Evidence log, Docs, Security, Privacy, Terms | Live | Public pages at `/evidence`, `/docs`, `/security`, `/privacy`, `/terms` |

## Mainnet evidence

Recorded in [docs/MAINNET_LIVE_TEST.md](docs/MAINNET_LIVE_TEST.md) and re-read from the public RPC by `pnpm verify:evidence` (block numbers, times and addresses below come from that read). Router: [`0x30043743De382d54f03eA36236305ca06240F52d`](https://mainnet.qie.digital/address/0x30043743De382d54f03eA36236305ca06240F52d#code).

**Payments**

| Date (UTC) | What it was | Amount | Transaction | Block | Payer | Recipient |
|---|---|---|---|---|---|---|
| 2026-11-26 20:34:13 | Invoice INV-0001 paid in QUSDC: approve exactly 0.10, then `pay()`. Merchant received 0.0995 QUSDC, fee 0.0005. | 0.10 USD | [`0x84b8be77…45bf53e9`](https://mainnet.qie.digital/tx/0x84b8be774c00c68116977fc808a7f26866d4c92c26ea336eb4da23e045bf53e9) | 12194125 | `0xf543…2186` | `0xeA17…1Ec6` |
| 2026-11-26 20:46:30 | Single-use payment link paid with Pay with QIE: a swap of QIE for exactly the missing 0.04 QUSDC, then approve exactly 0.05 and `pay()`. Merchant received 0.04975 QUSDC, fee 0.00025. | 0.05 USD | [`0xbb4f45e9…b54eec5a`](https://mainnet.qie.digital/tx/0xbb4f45e96938b49431302ab8f5df7c2cd35ad9c240f62e26f2566c83b54eec5a) | 12194329 | `0xf543…2186` | `0xeA17…1Ec6` |

Both were completed by the indexer after 3 confirmations, and the on-chain balances matched the fee formula to the unit. The swap for the second payment cost 0.253196 QIE.

**Supporting transactions**

| Date (UTC) | What it was | Transaction | Block |
|---|---|---|---|
| 2026-11-26 15:25:00 | Deploy the router | [`0xdf7a477e…79e800`](https://mainnet.qie.digital/tx/0xdf7a477ec345f77f90cbf41e136d2e29d8a303834659b2951d1232d1fa79e800) | 12188993 |
| 2026-11-26 15:25:07 | Allow QUSDC as the settlement token | [`0xb1c96cb3…f58457`](https://mainnet.qie.digital/tx/0xb1c96cb3fa4a780953405eeb6c21d06cc403c26ab900db0b50eb91f182f58457) | 12188995 |
| 2026-11-26 15:25:11 | Start the ownership transfer | [`0xd7d962ae…bc09e7`](https://mainnet.qie.digital/tx/0xd7d962aef351282ee51c44b8c7b871b5db701180d2b6bca5d949c952f1bc09e7) | 12188996 |
| 2026-11-26 15:32:50 | Accept ownership (the owner wallet) | [`0xb3078710…a55e8`](https://mainnet.qie.digital/tx/0xb3078710df40c155b1f82df4d8a109a9074962c14d428aa5102c6ccfbf7a55e8) | 12189123 |
| 2026-11-26 20:33:58 | Approve exactly 0.10 QUSDC | [`0x56f88b58…f142cf3`](https://mainnet.qie.digital/tx/0x56f88b580b0831e316deb1e29c0ef959fea47f62e0c9c978607bdb8f7f142cf3) | 12194121 |
| 2026-11-26 20:44:56 | Swap on QIEDEX (`swapETHForExactTokens`) | [`0x7cc32d70…fa28431`](https://mainnet.qie.digital/tx/0x7cc32d7092a0eb452722f40bf2f570cd4c5e444802f054d07d7280681fa28431) | 12194303 |
| 2026-11-26 20:46:19 | Approve exactly 0.05 QUSDC | [`0x1078df58…51ea5c`](https://mainnet.qie.digital/tx/0x1078df58958e01a689ae8fe3a4d1a6f78e73d09c74c0fa8722db16551d51ea5c) | 12194326 |

**Not listed yet.** A tenth transaction, an Individual account sending 0.00167 QUSDC to a wallet address (a router `payout`, `0xe9128aa7…01d4`, 29 Nov 2026), is recorded as Test C in [docs/MAINNET_LIVE_TEST.md](docs/MAINNET_LIVE_TEST.md) and was read from the explorer's API, but it is not in the tables above until `pnpm verify:evidence` has re-read it: QIE's public RPC endpoints did not answer during this update (timeouts and 502s), so that run could not be made. The verifier has been extended to check `PayoutSettled` events (router, QUSDC, the 0 bps payout fee) and will cover it on its next run. The swap in Test B above is the only swap recorded; the Swap page's own transactions are not yet in the log.

Check it yourself: `pnpm verify:evidence` re-reads every transaction in that document from QIE's public RPC (read-only, no key) and checks that it succeeded and that every `PaymentSettled` and `PayoutSettled` event is from the router, in QUSDC, with the fee the formula gives. The nine transactions in the tables above passed it on 28 Nov 2026.

## Safety and tests

**Tests** (`pnpm exec vitest run` over every package, then `pnpm contracts:test`, with the local chain stopped, 2 Dec 2026; 1450 Vitest tests in 115 files plus 86 contract tests, none failed or skipped):

| Suite | Files | Tests passed |
|---|---|---|
| Domain core (`packages/core`) | 40 | 673 |
| Web app (`apps/web`) | 52 | 604 |
| Database (`packages/db`) | 5 | 41 |
| Configuration (`packages/config`) | 4 | 65 |
| Chain access (`packages/chain`) | 7 | 25 |
| Email (`packages/email`) | 3 | 24 |
| Worker (`apps/worker`) | 4 | 18 |
| Router contract (Hardhat, `pnpm contracts:test`) | 9 | 86 |

`pnpm test:chain` additionally runs the indexer and `syncOnce` end to end against a real local Hardhat node and the real contracts; it was not re-run for this update.

**Smoke test:** `node scripts/smoke-prod.mjs https://tidewirepay.xyz` runs read-only checks: public pages, health, a real 404, security headers, no source maps, the email-code screens, protected routes (including the Individual pages and the confirmation endpoints) refusing anonymous callers, the sync endpoint refusing a call without its secret, and what the landing page claims. The latest run, on 2 Dec 2026: 47 checks, **43 passed, 1 failed, 3 skipped**. The failure is "the payment sync is not stale": the last successful sync was about 6.8 hours old (the scheduled GitHub run had not fired and nobody had opened a signed-in page), which is the scheduler limitation under [Known limitations](#known-limitations). The 3 skipped checks (a public invoice, payment link and receipt page) need real addresses that the script is given with `--invoice`, `--link` and `--receipt`; they are reported as skipped, never as passed.

**Security headers** on every response: a per-request nonce-based Content-Security-Policy (no `unsafe-eval`; connections only to the app and `*.qie.digital`; no framing), HSTS for one year, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, a strict `Referrer-Policy` and a `Permissions-Policy`. No `x-powered-by` header and no browser source maps. Sessions are checked against the database on every request.

**Immutability guards** created by the migrations and checked by `node scripts/migrate-prod.mjs --verify`: `ledger_entry_immutable`, `ledger_tx_immutable`, `audit_immutable`, `payment_event_immutable`, `ledger_balanced_check` (every ledger transaction balances) and `payment_quoted_amount_immutable`.

## Known limitations

- **The contracts are not audited.** `TidewireRouter` has 86 tests, a coverage gate that requires 100% line and branch coverage of the router (`pnpm contracts:coverage`) and verified source, but no third-party audit. Use small amounts.
- **On-chain payments cannot be undone.** Once the router has moved the QUSDC it is in the recipient's wallet; neither Tidewire nor the router can take it back or refund it. Check the recipient and the amount before you sign.
- **Payment status relies on the indexer plus an on-demand sync.** There is no always-on worker in production (the free Vercel plan). The sync runs when someone has a screen open (the fast confirmation), when a signed-in page loads and the last sync is over 20 seconds old, from a GitHub Actions schedule and from one daily Vercel cron. The schedulers are best effort: GitHub starts scheduled runs late or not at all, so a payment nobody is watching can stay "Confirming on QIE" until the next sync, and `/api/health` can report the sync as stale. The money itself is not affected: the chain has it, and the next sync applies it.
- **QIE ID names are not live yet.** QIE has not published a resolver, so you pay an address or a Tidewire @handle; nothing in the app resolves a QIE ID.
- **Swaps are limited in size and price impact.** QIEDEX liquidity is thin, so a single swap is limited to roughly $130 to $140 (the Swap screen shows this), and a swap or a Pay with QIE offer above 3% price impact is refused. Quotes move; the app shows the live numbers before anything is signed.
- **The QIE oracle price is used only when it is fresh.** The network-fee estimate and the dollar total use the QIE Oracle only when its last update is under an hour old and within 5% of the QIEDEX price; otherwise they use the QIEDEX price (labelled "price from QIEDEX"), and show nothing when neither can be trusted. On 29 Nov 2026 the feed was about 36 hours old, so the QIEDEX price was in use.
- **A browser wallet is only as safe as its recovery phrase.** Tidewire never sees the keys and cannot recover them: lose the 12 words and the passcode, lose the wallet. Back it up from the wallet menu.
- **Real money only.** There is no testnet and no demo mode: every payment on https://tidewirepay.xyz is on QIE Mainnet with real QUSDC.

## Quick start

Requirements: Node 22 or 24 (`>=22 <25`), pnpm 12.23, and two hosted Neon Postgres databases (one for development, one for tests). Put the connection strings in a local `.env` (copy `.env.example`); never put a value in this repository.

```bash
pnpm i
pnpm db:migrate && pnpm db:seed   # migrate and seed the development database
pnpm chain:node                   # local Hardhat chain (31337), mines about every second
pnpm contracts:deploy:local       # deploy the router and a test token to it
pnpm dev                          # web app on :3000 and the local worker
```

```bash
pnpm test                         # all Vitest suites (they run only on TEST_DATABASE_URL)
pnpm contracts:test               # Hardhat tests for the router
pnpm test:chain                   # end to end against a real local node
pnpm verify:evidence              # re-read the mainnet transactions (read-only)
```

Deploying to Vercel, the production variables, the database migration and the checklist are in [docs/DEPLOY.md](docs/DEPLOY.md).

## Environment variables

Names only. "Required" means required in production.

| Variable | Required | Service | Description |
|---|---|---|---|
| `APP_URL`, `NEXT_PUBLIC_APP_URL` | Yes | Vercel | The public address (https); every link in emails and pages is built from it |
| `CHAIN_ID`, `NEXT_PUBLIC_CHAIN_ID` | Yes | QIE | `1990` in production; `31337` for the local chain |
| `DATABASE_URL` | Yes | Neon | The application database (use the pooled connection in production) |
| `TEST_DATABASE_URL` | Tests only | Neon | A separate database for the test suites |
| `BETTER_AUTH_SECRET` | Yes | Better Auth | Signs sessions |
| `LEGACY_REDIRECT_HOST` | No | Vercel | An old host that permanently redirects to `APP_URL` (except `/api/internal/sync`); read at build time by `next.config.ts` |
| `BETTER_AUTH_URL` | No | Better Auth | Defaults to `APP_URL` |
| `DATA_ENCRYPTION_KEY` | Yes | | 32 random bytes, base64, for encrypted fields |
| `CRON_SECRET` | Yes | Vercel, GitHub | Bearer token that protects `/api/internal/sync` |
| `EMAIL_TRANSPORT` | Yes | | `console`, `resend` or `smtp` (production uses `resend`) |
| `EMAIL_FROM` | Yes | | Sender shown on emails |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD` | With `smtp` | Gmail or any SMTP server | The mail server and its login |
| `RESEND_API_KEY` | With `resend` | Resend | The Resend API key |
| `QIE_RPC_URLS` | No | QIE | Comma-separated RPC endpoints; defaults to QIE's public list |
| `CONFIRMATIONS`, `INDEXER_MAX_RANGE`, `INDEXER_POLL_MS` | No | | Confirmations before a payment is final (3), logs per request, and the local worker's poll interval |
| `QIEDEX_API_URL`, `QIEDEX_ROUTER` | No | QIEDEX | Only for a local setup; the mainnet values are built in |
| `FEE_ESTIMATE_CHAIN_ID` | No | | Which chain the network-fee estimate reads |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | No | Upstash | A shared rate limiter (set both or neither) |
| `SENTRY_DSN` | No | Sentry | Error reporting |
| `MAINTENANCE_MODE` | No | | Feature flag |
| `DEV_TEST_WALLET_ENABLED` | No | | Must be false in production |
| `LOCAL_PRODUCTION_CHECK` | No | | Local machines only: runs a production build on the local chain |

`REPO_URL` is not an environment variable: it is a constant in [apps/web/lib/brand.ts](apps/web/lib/brand.ts) (the repository link the footer and the landing page show), changed in code, not in the environment.

Validated in [packages/config/src/env.ts](packages/config/src/env.ts). Production refuses to start if `CHAIN_ID` is not 1990, the address is not https, a secret looks like a placeholder, or `CRON_SECRET` is missing.

## Repository layout

```
apps/
  web/                 Next.js app: pages, API routes, checkout, receipts, sync and health endpoints
  worker/              Long-running indexer and jobs for local development
packages/
  core/                Domain logic: payments, state machine, ledger, invoices, links, batches, wallets, sync
  db/                  Prisma schema, migrations, immutability triggers, tenant scoping
  chain/               viem clients, router ABI, deployment addresses, QIEDEX client
  contracts/           TidewireRouter.sol, tests, deploy and verify scripts (Hardhat)
  email/               Email templates and the console, Resend and SMTP transports
  config/              Environment validation and shared settings
scripts/               Smoke test, evidence check, browser checks, production migration helper
docs/                  Specifications, deployment guide, mainnet record, progress log
tools/qie-probe/       Read-only probe of the QIE network
reference-contracts/   Reference Solidity used while designing the router
reference-scripts/     Reference scripts used while designing the deployment
.github/workflows/     CI and the sync workflow
```

## Roadmap

After the hackathon:

- **Fiat payout and on-ramp partners.** Bank transfers and local-currency payouts through licensed partners, so recipients can cash out to local accounts.
- **Global accounts.** One group with several country entities and consolidated views.
- **Remaining pages.** Clients, ledger views and reports, organisation settings, team roles and approvals, API keys and webhooks.
- **More chains.** The router and indexer already track a router address per chain; further QIE-compatible networks are the next step.


Libraries (the versions installed in this repository):

| Library | Version | Used for |
|---|---|---|
| Next.js | 15.5.29 | Web app and API routes |
| React | 19.3.1 | User interface |
| Tailwind CSS | 4.3.5 | Styling |
| TypeScript | 5.9.3 | Language, strict mode |
| Prisma (`@prisma/client`) | 6.19.3 | Database access and migrations |
| viem | 2.58.4 | QIE chain reads and decoding |
| wagmi | 3.7.11 | Wallet connection |
| Better Auth | 1.7.27 | Email sign-in, sessions, verification |
| TanStack Query | 5.108.4 | Client data fetching |
| Zod | 4.6.7 | Input validation |
| `@react-pdf/renderer` | 4.9.1 | Invoice and receipt PDFs |
| React Email | 6.11.16 | Email templates |
| Nodemailer | 10.6.1 | SMTP email transport |
| Hardhat | 2.29.2 | Contract build and tests |
| OpenZeppelin Contracts | 5.1.0 | Ownable2Step, Pausable, ReentrancyGuard |
| Solidity | 0.8.24 | Router contract |
| pg-boss | 12.39.0 | Jobs for the local worker |
| Vitest | 5.1.1 | Tests |
| Playwright (`playwright-core`) | 1.65.1 | Real-browser check scripts |
| axe-core | 4.14.1 | Accessibility checks in those scripts |
| Turborepo | 2.11.13 | Monorepo task runner |

## License

MIT License, Copyright (c) 2026 Fastlanexbt. See [LICENSE](LICENSE).
