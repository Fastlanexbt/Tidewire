# Tidewire: QIE Ecosystem Integration

> QIE judges give bonus points to projects that integrate several QIE components (QIE Wallet, QIE, QIE ID, QIEDEX, Oracles). Tidewire integrates all of them. Facts below were collected on 24 Nov 2026 from QIE's docs, the QIEDEX API and the QIE explorer. **Re-verify every address on the explorer before mainnet use.** This document wins over older docs on QIE integration details.

---

## 1. QIE Mainnet
- Chain 1990. RPCs `rpc1mainnet` … `rpc5mainnet.qie.digital`.
- **Tidewire is mainnet-only.** A QIE testnet (chain 1983) exists but is not used. Local development uses the in-process Hardhat chain (31337) with MockUSDC.
- **Measured 24 Nov 2026 (`docs/feasibility/rpc-probe-report.md`):** all 5 mainnet RPCs are healthy (12/12 methods each, no rate limiting on a 20-call parallel burst). **rpc5 is the fastest** (median 222 ms vs 292–321 ms for the others).
- The app and Hardhat config must use a **viem `fallback()` in this order: rpc5, rpc1, rpc2, rpc3, rpc4**, and must not depend on a single endpoint (the founder's first probe saw `rpc1testnet` time out, so single-endpoint dependence is a known risk).
- All RPCs reject `eth_getLogs` spans over **10,000 blocks** (`maximum [from, to] blocks distance: 10000`).

## 2. QIE Wallet
- Detect via EIP-6963 `info.rdns === 'me.qiewallet'`; `window.qie` is its dedicated provider. **Both are handled (fix, 26 Nov 2026):** wagmi only discovers wallets through EIP-6963, so `lib/wallet/qie-provider-bridge.ts` re-announces `window.qie` as `me.qiewallet` when the wallet has it but did not announce itself (including when it is injected after the page loads). The real announcement wins when it exists, so there is never a duplicate, and QIE Wallet is always ranked first, before MetaMask, Rabby and the rest.
- Signup and login screens show **"Continue with QIE Wallet"** as the first wallet option (above MetaMask). It is a **real login method (M3)**: sign a one-time SIWE-style message proving wallet ownership, linked to the Better Auth user (endpoints in API_SPECIFICATION §2; flow and rules in ACCOUNT_TYPES §2). Email verification is still required before creating payments. Onboarding follows ACCOUNT_TYPES: the built-in wallet is the default; connecting QIE Wallet is secondary.
- Install link when missing: qiewallet.me.

## 3. QIE Stable Coin (QUSDC)
- `0x3F43DA82eC9A4f5285F10FaF1F26EcA7319E5DA5`, 6 decimals, verified source, no pause/blacklist/proxy.
- Backed 1:1 by WUSDC `0xA6d5BadE588699aD37dc29110aca0852575e26cb`.
- Other tokens also call themselves "QUSDC" on mainnet. **Always identify by address**, and cross-check against the QIEDEX verified list (`/tokens/verified`).

## 4. QIEDEX (swaps)
Contracts (from QIEDEX docs):

| Contract | Address |
|---|---|
| Router | `0x08cd2e72e156D8563B4351eb4065C262A9f553Ef` |
| Factory | `0x8E23128a5511223bE6c0d64106e2D4508C08398C` |
| WQIE | `0x0087904D95BEe9E5F24dc8852804b547981A9139` |

Public API, base `https://api.dex.qie.digital` (no API key; GET only; rate limit 120 requests/min per IP, 60/min on swap endpoints; OpenAPI at `/openapi.json`):
- `/quote`: expected output + minimum after slippage
- `/swap`: same, plus an **unsigned router transaction** and, if needed, an **unsigned approval transaction** (`recipient` required, `from` enables balance/allowance checks)
- `/tokens`, `/tokens/{address}`: USD prices and liquidity
- `/tokens/verified`: the official verified token list
- `/pairs`, `/summary`, `/health`

**Liquidity reality (24 Nov 2026):** the main WQIE/QUSDC pool held about 28.3k WQIE and 4.6k QUSDC (~$9.2k), with very low daily volume; total QIEDEX TVL was ~$26k. So:
- Always show **price impact** and the minimum received before signing.
- Block swaps whose price impact exceeds **3%**, and suggest a smaller amount.
- Use swaps for small amounts (paying a small invoice in QIE, topping up network fees), not large treasury conversions.
- **Per-swap limit: about $130–140.** With roughly 4.6k QUSDC in the main pool, a 3% price-impact cap allows only about $130–140 of QUSDC per swap (constant-product estimate; recompute from live reserves via `/quote`). "Pay with QIE" and the swap screen must say this clearly (for example "Pay with QIE works for amounts up to about $130 right now because QIE liquidity is limited") and suggest paying in QUSDC for larger amounts. The real limit is whatever `/quote` reports at 3% impact, not the constant in this paragraph.

**Features using QIEDEX:**
1. **Swap screen** (individual Assets sheet and business Treasury): QIE ↔ QUSDC using `/quote` then `/swap`; the user signs the returned unsigned transactions in their wallet.
2. **Pay with QIE at checkout:** if the payer has no QUSDC but has QIE, offer "Pay with QIE". Step 1 swaps the needed QUSDC to the payer's own wallet via `/swap` (exact-output if the API supports it, otherwise exact-input with a small buffer), and step 2 is the normal `TidewireRouter.pay()`. The merchant always receives QUSDC. (A single-transaction swap-and-pay router function is a later upgrade, only after the QIEDEX router interface is confirmed.)
   - **Confirmed against `/openapi.json` (v0.2.0) and live responses, 26 Nov 2026 (M8b):** `/quote` and `/swap` are GET-only and DO support exact-output (`amountOut` in base units, or `amountOutDecimal`), so Pay with QIE buys exactly the shortfall and never needs a buffer. `/swap` also takes `from`, `recipient`, `deadline`, `slippageBps`, `simulate`, `approve` and `acceptHighImpact` (needed above 10% impact; Tidewire never sets it). Native QIE in is `QIE` (or `0xEeee…`): the method is `swapETHForExactTokens`, `tx.value` is the maximum QIE (unspent QIE is refunded) and `approval` is `null`. `priceImpactPct` is a percent and excludes the 0.3% pool fee (`totalCostPct` includes it). `quote.sizeGuidance.maxUsdFor3PctImpact` gives the limit directly (live about $141 at capture, consistent with the paragraph above). `/tokens/verified` is a Uniswap token list (`chainId` per token, native QIE included), not a bare address array. **Sender balance (captured live 26 Nov 2026):** when `/swap` is given `from` and that wallet holds less QIE than the swap can cost, QIEDEX still returns a normal quote and transaction but adds a warning `INSUFFICIENT_BALANCE` (severity `danger`, `requiresConfirmation: true`, `balance.sufficient: false`); it also always adds an info warning `KEEP_GAS_RESERVE` (its balance check ignores network fees). This is about the payer's wallet, not the swap, so Tidewire shows its own "not enough QIE" message instead of refusing the quote. Everything Tidewire builds is re-checked against the QIEDEX router address above before the payer sees it.
3. **Top up network fees:** swap a small amount of QUSDC → QIE.
4. **Token safety:** use `/tokens/verified` to label tokens and refuse unverified look-alikes.
5. Rate limits: the server caches `/tokens` and `/summary` for 30 s; quotes are requested per user action only.

## 5. QIE ID & QIE Pass
What QIE has announced:
- **QIE ID** = a human-readable payment name, e.g. `john.qie`. A free tier gives a random EVM-compatible ID (like `xyr34567.qie`); named IDs are a one-time paid purchase (from $5).
- **QIE Pass** = reusable KYC (verification done once through QIE's partner Sumsub, then reused across participating platforms with user consent). Partners get a "simple integration widget". Announcements also mention an on-chain trust/reputation score.
- **No public developer API or resolver contract was found** in QIE's docs as of 24 Nov 2026.

**Action for the founder (now):** ask the QIE team (Telegram / info@qiewallet.me) for (1) the QIE ID name-resolution method (contract or API) for chain 1990, (2) QIE Pass partner widget access and its webhook/verification result format, and (3) whether a trust-score API exists. Record the answers in PROGRESS_LOG.

**Pitch wording (honesty):** "pay people by name (@handle today, QIE ID names as soon as QIE's resolver is available)". Never claim QIE ID payments work until the adapter returns real resolver data.

**Integration design (works before and after access is granted; the adapter is built in M3):**
- `packages/core/src/identity/qie-id.ts` exposes `resolveName(name) → address | null`, `reverseLookup(address) → name | null` and `getPassStatus(address) → 'verified' | 'unverified' | 'unknown'`, behind an adapter interface.
- Until the real API is available, the adapter returns `null`/`'unknown'` and the UI falls back to Tidewire `@handles` and wallet addresses. **No fake verified badges.**
- Send screens accept `name.qie`, `@handle` or `0x…`; a resolved name always shows the resolved short address and asks for confirmation before the first payment to it.
- Profile: "Link your QIE ID" (shows your `.qie` name on receipts and your Receive screen).
- Business verification page: "Verify with QIE Pass" button (H1 KYB path) once the widget is available.
- Badges: "Verified with QIE Pass" on business profiles, invoices, checkout and recipient rows, only when the adapter returns `'verified'` from QIE's real data.

## 6. QIE Oracle
- QIE publishes oracle contracts on QIE L1, including a QIE price feed at `0x3Bc617cF3A4Bb77003e4c556B87b13D556903D17` (interface and decimals to confirm on-chain from the oracle docs).
- **Confirmed on mainnet, read-only, 26 Nov 2026:** the feed is a Chainlink `AggregatorV3`-shaped contract: `decimals()` = **8**, `description()` = **"QIE / USDT"**, `version()` = 1, `latestRoundData()` and `getRoundData(uint80)`, `owner()`. It has **no** `latestAnswer()`, `latestRound()` or `latestTimestamp()`. One reading: round 20349, answer 16169888 = **0.16169888 USDT per QIE** (read as US dollars; the QIEDEX cross-check guards the peg), WQIE on QIEDEX 0.1588 (1.8% apart). **Update cadence is irregular:** over the last 400 rounds (about 73 days) the median gap was 33 minutes, the 90th percentile 11 hours and the longest about 5 days; the feed was older than one hour for roughly 87% of that time, and on 26 Nov it had not updated for over two hours. With the "hide if older than 1 hour" rule the USD estimate is therefore hidden most of the time. `node scripts/oracle-check.mjs` shows the live state. The threshold is one constant (`ORACLE_MAX_AGE_SECONDS`, `packages/core/src/oracle/index.ts`); changing it is the founder's call.
- **Source order (founder decision, 26 Nov 2026, after the freshness finding above):** the network-fee USD estimate uses (a) the QIE Oracle when it is fresh (≤ 1 hour; when QIEDEX is also readable the two must be within 5%), otherwise (b) the QIEDEX `/tokens` price of WQIE, labelled **"price from QIEDEX"**, and (c) is hidden only when neither is available or when both are fresh and more than 5% apart. The screen shows the source in a small caption. This supersedes the "hide when stale" wording in the next bullet.
- **The Oracle integration is REQUIRED for H0** (the judges list Oracles); it is built in M10. Before wiring it, read the oracle "Smart Contract Integration" page and call the feed on mainnet to confirm the interface, `decimals()` and freshness, then record the result in PROGRESS_LOG.
- Use it to show **network fees in USD** (never for payment amounts), and cross-check against the QIEDEX `/tokens` price. **Only the USD estimate is hidden at runtime**, when the oracle is stale (> 1 h), reverts, or differs from QIEDEX by more than 5%. The integration itself is not optional.

## 7. QIE Bridge
- `https://bridge.qie.digital`: bridges USDC/USDT from Ethereum to QIE as `wUSDC.eth` (`0x0e93FAcc0a2cfD418403f3AD3EEfB5C8b2dfAec7`) / `wUSDT.eth`.
- QIEDEX's bridge guide doesn't describe the QUSDC mint step. The QUSDC site (stable.qie.digital) describes WUSDC → QUSDC. **Founder: confirm the exact user path with the QIE team** before writing the in-app "Add dollars" guide.
- In-app: "Add dollars" shows the bridge steps with links; never automates bridging in H0.

## 8. Where each integration is built

| Integration | Milestone |
|---|---|
| QIE Wallet sign-in (real login method) + connect | M3 |
| QUSDC settlement | M1, M5 onward |
| QIE ID resolution, @handle fallback, Link QIE ID | M3 (adapter) + M5b (send/receive) |
| QIEDEX client (`packages/core/src/dex/qiedex.ts`), swap screen, top up network fees (business Treasury gets the same swap in M10) | M5b |
| Pay with QIE at checkout | M8b |
| QIE Pass badges | M8b (if access granted; otherwise stays hidden) |
| QIE Oracle USD fee estimate (**required**; only hidden at runtime if stale) | M10 |
| Bridge guide | M5b |
