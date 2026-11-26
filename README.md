# Tidewire

**One platform. Borderless payments. Built on QIE.**

**Tidewire is a borderless payments platform for individuals, businesses and global teams.** Send, receive, invoice and pay anyone in the world in digital dollars (QUSDC): sign in with QIE Wallet, pay people by name (@handle today, QIE ID names as soon as QIE's resolver is available), and pay in QIE while the other side receives dollars, all settled in seconds on QIE Mainnet.

**The problem we're solving:** freelancers, remote teams and growing companies lose days and a painful share of every payment to bank wires, hidden FX markups and middlemen when money crosses borders. Tidewire combines the speed and low cost of stablecoins with the simplicity of a normal payments app, and is building toward licensed banking partners so users can cash out to local bank accounts. Get paid or pay contractors anywhere, without high fees, hidden markups or paperwork chaos.

> QIE Hackathon 3.0 · Track: **Commerce & Real World**

---

## The problem

Moving money across borders is still slow, expensive and confusing:

- A freelancer in one country waits days, and loses a large slice in fees, to get paid by a client in another.
- A small business paying contractors in five countries juggles banks, apps and spreadsheets, and still can't see what's paid and what isn't.
- Crypto is fast and cheap, but long wallet addresses, gas tokens and "which network?" questions scare normal users away, and scammers exploit that confusion.

## What Tidewire does

| Account | For | What you can do |
|---|---|---|
| **Individual** | Freelancers, remote workers, anyone | Sign up with an @handle, connect your wallet, send and receive digital dollars, swap QIE ↔ USD (the Individual app is being finished after the Business basics) |
| **Business** | Agencies, studios, small companies | Invoices, payment links, single and batch payouts (up to 200 people in one transaction), recipients, receipts, a dashboard of balances and recent payments |
| **Global** | Companies operating in several countries | **Coming soon** |

**Wallets:** you sign up with your email and **connect the wallet you already own**: **QIE Wallet** first, or MetaMask. You can also use **Continue with QIE Wallet** to sign in. If you do not have one yet, the app links you to **Get QIE Wallet**. A **built-in wallet** (no seed phrase) is **coming soon**; it is not part of this release. Tidewire never holds your keys or your money.

Team roles and approvals, two-factor sign-in, reports and cards are also **coming soon**.

## Built on the QIE ecosystem

| QIE component | How Tidewire uses it | Status |
|---|---|---|
| **QIE Mainnet** (chain 1990) | All settlement through the `TidewireRouter` contract: fast (~3.6 s blocks) and cheap | Planned |
| **QIE Wallet** | First-class sign-in and payment signing ("Continue with QIE Wallet") | Planned |
| **QIE Stable Coin (QUSDC)** | The dollar every invoice, link and payout settles in | Planned |
| **QIEDEX** | In-app swaps through the QIEDEX API: pay in QIE and the merchant still receives QUSDC; top up QIE for network fees | Planned |
| **QIE ID & QIE Pass** | Pay a name instead of an address (`name.qie`); "Verified with QIE Pass" trust badges on businesses and recipients | Planned (pending QIE ID API access) |
| **QIE Oracle** | Live QIE/USD price for network-fee estimates in dollars | Planned |
| **QIE Bridge** | Guided "Add dollars" flow: bring USDC from Ethereum onto QIE | Planned |

*Status is updated as each milestone ships: Planned → In progress → Live (with transaction links).*

## What's new

1. **Pay in QIE, get paid in dollars.** A payer who only holds QIE can still pay a USD invoice: Tidewire swaps through QIEDEX at checkout and the merchant receives exact QUSDC. Because QIEDEX liquidity is thin, this works for small amounts (about $130–140 per swap); the app says so and suggests paying in QUSDC for larger amounts.
2. **Pay a name, not an address.** Send to `@sarah` instead of a 42-character address, which removes the most common way people lose money. QIE ID names (`sarah.qie`) will work as soon as QIE publishes a resolver; until then the app never shows a QIE ID or QIE Pass badge it cannot verify.
3. **Verified counterparties.** QIE Pass badges show who has been verified before you pay or accept an invoice, helping stop impersonation and invoice fraud.
4. **Receipts anyone can verify.** Every payment links to its QIE transaction, and the receipt shows the exact fee taken on-chain.
5. **One app for individuals and businesses** (multi-country Global groups are coming soon).
6. **Non-custodial with zero crypto jargon.** Users never see "gas", "nonce" or "wei". Tidewire never holds user funds; the contract moves money directly between wallets.

## How a payment works

```
1. Business creates an invoice  ─►  2. Client opens the link on their phone
3. Client pays with QIE Wallet or MetaMask (QUSDC, or QIE swapped via QIEDEX)
4. TidewireRouter moves the funds wallet-to-wallet and takes a transparent fee
5. Tidewire's indexer confirms the event on QIE  ─►  invoice marked Paid, receipts emailed
```

The app never marks a payment complete because the browser says so; only a confirmed on-chain event can do that.

## How Tidewire meets the judging criteria

| Criterion | Tidewire |
|---|---|
| Originality & innovation | Pay-in-QIE/receive-USD checkout, pay-to-name, QIE Pass trust badges, one app across account types |
| Real-world usefulness | Real invoices, payouts and payroll for people and businesses working across borders |
| Product quality & UX | Mobile-first, no crypto jargon, fees shown before every payment, full loading/empty/error states |
| QIE ecosystem integration | QIE Mainnet, QIE Wallet, QUSDC, QIEDEX, QIE ID/Pass, QIE Oracle, QIE Bridge |
| User adoption potential | One-click QIE Wallet sign-in, shareable links and QR codes, batch payouts that bring many new wallets onto QIE at once |

## Architecture

```
Browser (Next.js) ── QIE Wallet / MetaMask signs transactions
      │
      ▼
Next.js API ── PostgreSQL (double-entry ledger, audit log)
      │                ▲
      ▼                │
QIE Mainnet ◄── Worker (indexer confirms every payment from chain events)
  ├─ TidewireRouter (settlement, fees, replay protection)
  ├─ QUSDC · QIEDEX router · QIE Oracle
```

- **Smart contract:** `TidewireRouter.sol`: non-custodial, fee hard-capped at 1%, pausable, replay-protected, batch payouts up to 200 recipients.
- **Backend:** Next.js 15, TypeScript, Prisma + PostgreSQL, pg-boss worker, viem.
- **Money:** integer base units only, with a double-entry ledger that rejects unbalanced entries at the database level.

## Smart contracts

| Contract | Network | Address |
|---|---|---|
| TidewireRouter | QIE Mainnet (1990) | [`0x30043743De382d54f03eA36236305ca06240F52d`](https://mainnet.qie.digital/address/0x30043743De382d54f03eA36236305ca06240F52d#code) (source verified; deployed in block 12188993, [deploy tx](https://mainnet.qie.digital/tx/0xdf7a477ec345f77f90cbf41e136d2e29d8a303834659b2951d1232d1fa79e800); 50 bps collection fee, 0 bps payout fee; QUSDC allowlisted; ownership held by a separate wallet) |
| QUSDC (settlement token) | QIE Mainnet | `0x3F43DA82eC9A4f5285F10FaF1F26EcA7319E5DA5` |

## Traction

Live on QIE Mainnet since 26 Nov 2026. So far these are the team's own test payments with real QUSDC, not customers; every one links to the explorer:

| Payment | Amount | How it was paid | Transaction |
|---|---|---|---|
| Invoice INV-0001 | 0.10 USD (merchant received 0.0995 QUSDC, fee 0.0005) | the payer held QUSDC: approve exactly 0.10, then pay | [`0x84b8…53e9`](https://mainnet.qie.digital/tx/0x84b8be774c00c68116977fc808a7f26866d4c92c26ea336eb4da23e045bf53e9) |
| Payment link (single use) | 0.05 USD (merchant received 0.04975 QUSDC, fee 0.00025) | **Pay with QIE**: [swap](https://mainnet.qie.digital/tx/0x7cc32d7092a0eb452722f40bf2f570cd4c5e444802f054d07d7280681fa28431) QIE for exactly the missing 0.04 QUSDC on QIEDEX, then pay | [`0xbb4f…ec5a`](https://mainnet.qie.digital/tx/0xbb4f45e96938b49431302ab8f5df7c2cd35ad9c240f62e26f2566c83b54eec5a) |

Both reached COMPLETED through the indexer after 3 confirmations, and the on-chain balances matched the fee maths to the unit (full record: [docs/MAINNET_LIVE_TEST.md](docs/MAINNET_LIVE_TEST.md)). Total volume so far: 0.15 USD.

## Run locally

Requirements: Node 22 or 24, pnpm, and two hosted Neon Postgres databases (one for dev, one for tests). No Docker. Put both connection strings in `.env` (`DATABASE_URL`, `TEST_DATABASE_URL`) and set `EMAIL_TRANSPORT=console` (emails are printed to the terminal). Set `APP_URL` to where the app is served (for example `http://localhost:3000`); every link, email and error URL is built from it, and the production domain is not decided yet.

```bash
pnpm i
pnpm db:migrate && pnpm db:seed
pnpm chain:node            # local Hardhat chain (31337), mines every ~1 s
pnpm contracts:deploy:local
pnpm dev
```

## Try it live (judges)

Tidewire runs only on **QIE Mainnet**, with real QUSDC; there is no testnet and no simulated demo. To try it with a small real amount, use the demo business account and funded demo payer wallet provided in the submission, and pay the **$0.10 test invoice**: _demo account details and invoice link to be added at launch_. Every payment links to its transaction on the QIE explorer.

## Honest limits

Tidewire is non-custodial software, not a bank. The built-in wallet, Global accounts, bank transfers, local-currency payouts, bill payments and cards are shown as **Coming soon**; they will only go live through licensed partners. Nothing in the app is simulated.

## Documentation

Full specification in [`docs/`](docs/): product requirements, account types, QIE ecosystem integration, system architecture, database schema, API, payment engine, blockchain architecture, design system, security, roadmap and feasibility reports.

## Credits

Built by Godwin ([@Shanks-btc](https://github.com/Shanks-btc)) for QIE Hackathon 3.0, with AI-assisted development (Claude Code). Uses OpenZeppelin Contracts, Next.js, viem, Prisma and Hardhat.
