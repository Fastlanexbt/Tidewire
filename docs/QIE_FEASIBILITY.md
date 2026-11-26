# Tidewire × QIE: Feasibility Assessment

> Question: **Can QIE Blockchain carry everything Tidewire needs?**
> Evidence gathered on 24 Nov 2026 from (a) QIE's public Blockscout explorer API (`mainnet.qie.digital/api/v2`), (b) a local run of the feasibility script against the Tidewire contracts. **Tidewire is mainnet-only (no testnet).** Direct QIE RPC calls were not possible from the build workspace (network sandbox), so **you must run the script yourself on mainnet** (§4) to complete the evidence.

---

## 1. Verdict

**Feasible, with one major business risk (stablecoin liquidity) and two engineering cautions.**

| Requirement | What Tidewire needs | What QIE has (evidence) | Result |
|---|---|---|---|
| EVM smart contracts | Solidity 0.8.24, OZ 5.1 | EVM chain; QUSDC itself is a verified Solidity 0.8.20 contract | ✅ |
| Speed | Confirmations in seconds | Mainnet avg block time **~3.6 s** (explorer `average_block_time: 3606` ms) | ✅ |
| Capacity | Batches of 200 payouts in one tx (~10.2M gas) | Block gas limit **4,294,967,295**; batch(200) = **0.24%** of one block. Network utilisation ~0.001% | ✅ |
| Cost | Cheap enough for small invoices | Base fee **1 gwei** (EIP-1559 active), gas price ~1.44 gwei → `pay()` ≈ 101k gas ≈ 0.00015 QIE; batch(200) ≈ 0.015 QIE | ✅ |
| Dollar stablecoin | 6-dp USD token, standard ERC-20 | **QUSDC** `0x3F43DA82eC9A4f5285F10FaF1F26EcA7319E5DA5`: verified source, symbol QUSDC, **6 decimals**, plain ERC-20 + AccessControl (`mint`/`burn` limited to `VAULT_ROLE`), **no proxy, no pause, no blacklist** | ✅ |
| Backing | 1:1 with USDC | WUSDC (bridged USDC) supply **8,935.61** vs QUSDC supply **8,929.09**, consistent with full backing | ✅ |
| Liquidity for real users | Payers must be able to get QUSDC easily | **Only ~$8,929 QUSDC exists, held by 107 addresses.** Every new payer must bridge USDC from Ethereum → WUSDC → mint QUSDC | ⚠️ **Major risk** |
| Token impersonation | Users must pay the real token | Mainnet has **several other tokens using the symbol "QUSDC"** (e.g. "QIE USDC (Mock)" at `0x88aB…ec2D` and `0xc2e4…CB30`) and other "USD" mocks | ⚠️ Use the **address**, never the symbol |
| Event indexing | `eth_getLogs` over block ranges | Blockscout indexes logs; **measured:** all 5 RPCs accept `eth_getLogs` up to **10,000 blocks** (50,000 fails: `maximum [from, to] blocks distance: 10000`) | ✅ (R5 measured) |
| Explorer verification | Judges must read the source | Explorer is **Blockscout**, so `@nomicfoundation/hardhat-verify` with `customChains` (apiURL `https://mainnet.qie.digital/api`) should work. **Measured:** the Etherscan-style API **exists** (`GET /api?module=contract&action=getabi` returned QUSDC's 33-entry ABI) | ✅ API exists; 🔲 a real `hardhat verify` of the feasibility test router is still to be confirmed |
| Wallet | Browser wallet + chain switching | QIE Wallet supports EIP-1193/EIP-6963; MetaMask works via custom network | ✅ |
| Network activity | Room for traction metrics | ~2,369 tx/day on mainnet, 158k total addresses: low traffic, so Tidewire's volume would be visible | ✅ (and an opportunity) |
| Test environment | Safe place to test | **No testnet is used.** Local Hardhat (31337) + MockUSDC for development; QIE Mainnet write tests use tiny real amounts (≤ 1.00 QUSDC cap) | ✅ |

---

## 2. Local proof: the Tidewire contracts run end to end

The feasibility script (`tools/qie-probe/scripts/feasibility.ts`, also kept in `reference-scripts/`) was run against an in-process Hardhat EVM with write tests enabled. Result: **FEASIBLE, 0 fail.**

| Check | Result |
|---|---|
| Deploy MockUSDC + TidewireRouter (paris bytecode) | PASS |
| `pay()` | PASS, **101,116 gas** |
| `payout()` | PASS, **96,677 gas** |
| `batchPayout(10)` | PASS, 582,538 gas |
| `batchPayout(50)` | PASS, 2,632,365 gas |
| `batchPayout(200)` | PASS, **10,157,893 gas** (= 0.24% of a QIE block) |
| Event retrieval + decode, fee = floor(amount × 50 / 10000) | PASS (fee 6,252,500 on 1,250.50) |
| Router holds no funds after every call | PASS (balance 0) |
| Identical `pay()` replay rejected | PASS (`AlreadySettled`) |

These numbers are EVM-deterministic. The same bytecode uses the same gas on QIE unless QIE has custom gas pricing for opcodes, which the mainnet write run (§4) will reveal.

---

## 3. Risks and what to do about them

### 3.1 ⚠️ QUSDC liquidity (business risk, the biggest one)
Only about $8.9k of QUSDC exists. A client in London who wants to pay a $2,000 invoice almost certainly holds no QUSDC and no QIE for network fees.

**Mitigations (in order of impact):**
1. **Talk to the QIE team now.** Tidewire would be a real QUSDC demand driver, so ask for: liquidity support, a fiat/USDC→QUSDC on-ramp partner, a gas-fee faucet or sponsorship for new payers, and listing in their ecosystem pages. This is also good for the hackathon's "QIE ecosystem integration" score.
2. **Product: a first-class "Get QUSDC" flow** on checkout. Step-by-step guidance (bridge USDC on QIE's stable site → mint QUSDC), with live balance detection that unlocks the Pay button once funds arrive. Also a "need QIE for network fees?" helper.
3. **Pilot with merchants whose clients are already crypto-native** (Web3 teams paying contractors, DAOs, crypto agencies). These users can bridge USDC in minutes.
4. **Payouts first, invoices second for traction.** A business that already holds QUSDC can pay 50 contractors in one batch, which creates 50 new QUSDC holders (wallet growth is a QIE milestone metric).
5. **Multi-token allowlist (H1).** The router already supports several allowlisted tokens. After verification, consider WUSDC (bridged USDC) as a second settlement token so payers don't need the mint step. **Founder decision**; needs the same verification checklist.

### 3.2 ⚠️ Fake "QUSDC" tokens on mainnet
Several tokens use the symbol QUSDC. Tidewire must:
- hard-code the canonical address in `packages/chain/src/addresses.ts` (never look up by symbol);
- show the token address on checkout ("QUSDC · 0x3F43…5DA5 ✓ Verified");
- have the indexer reject any event where `token` ≠ the allowlisted address (the contract allowlist already enforces this).

### 3.3 RPC behaviour (measured 24 Nov 2026 on QIE Mainnet; see `docs/feasibility/`)
- ✅ `eth_getLogs` max range = **10,000 blocks** on all 5 RPCs (larger spans are rejected). `INDEXER_MAX_RANGE` default stays 2000 and must never exceed 10000.
- ✅ RPC rate limits: none observed. A burst of 20 parallel calls succeeded 20/20 on every endpoint. All 5 endpoints are healthy; rpc5 is fastest (median 222 ms vs ~300 ms).
- ✅ Opcodes: PUSH0 (Shanghai) is supported; **TLOAD (Cancun) is NOT supported**. Keep `evmVersion: "paris"`.
- 🔲 Reorg/finality behaviour → sets `CONFIRMATIONS` (default 3 ≈ 11 s). Not yet measured; needs the mainnet write run.
- If public RPCs ever throttle the indexer, run QIE's node yourself or use a paid provider (NOWNodes lists QIE support).

### 3.4 ℹ️ QUSDC has no freeze or blacklist
That's good for users (no one can freeze a merchant's funds), but it means **sanctions screening must happen in Tidewire's app layer** (SECURITY §2 T13) once volume grows.

---

## 4. Run the test yourself (completes the evidence)

All commands are PowerShell, run from the standalone probe project `tools/qie-probe` (a separate package, excluded from the pnpm workspace). Once the app exists, `packages/contracts` gets the same script copied unchanged.

```powershell
cd "C:\Users\Philip Odey\Desktop\Tidewire\tools\qie-probe"

# 1) Local self-test (no network needed)
$env:FEASIBILITY_WRITE = "1"
npx hardhat run scripts/feasibility.ts
Remove-Item Env:FEASIBILITY_WRITE

# 2) Mainnet, read-only (free, no key needed)
npx hardhat run scripts/feasibility.ts --network qieMainnet

# 2b) RPC + explorer probe (read-only): every RPC, every method, log ranges, rate limits, Blockscout APIs
npx ts-node scripts/rpc-probe.ts

# 3) Mainnet WRITE test: SKIPPED (founder budget decision, 26 Nov 2026; about 3 QIE in total). The live
#    check is docs/MAINNET_LIVE_TEST.md instead (a $0.10 invoice and a $0.05 Pay with QIE link on the real router).
#    If it is ever run: real QUSDC, tiny amounts. Keys live in YOUR shell only (never in chat or files).
#    Needs: deployer with >= 0.05 QIE and >= 1.00 QUSDC; FEASIBILITY_RECIPIENT = your own second wallet.
#    Spends at most 1.00 QUSDC (cap enforced in code) and waits 10 s before the first tx (Ctrl+C to cancel).
#    Deploys a throwaway "feasibility test router" (NOT the production router); never deploys MockUSDC.
$env:DEPLOYER_PRIVATE_KEY = "0x..."
$env:FEASIBILITY_RECIPIENT = "0x..."
$env:FEASIBILITY_WRITE = "1"; $env:FEASIBILITY_ALLOW_MAINNET = "1"
npx hardhat run scripts/feasibility.ts --network qieMainnet

# Clear everything afterwards
Remove-Item Env:DEPLOYER_PRIVATE_KEY, Env:FEASIBILITY_RECIPIENT, Env:FEASIBILITY_WRITE, Env:FEASIBILITY_ALLOW_MAINNET
```

Each run writes `feasibility-report-<chainId>.md` (and `.json`) into the current folder; move them into `docs/feasibility/`. Commit the QIE mainnet reports to `docs/feasibility/`, because they're strong evidence for judges and investors that the product was engineered against the real chain.

**What "pass" looks like on QIE:** R1–R3 PASS; R4 informational; R5 ≥ 1,000 blocks (measured: 10,000); R4 TLOAD WARN is expected (measured: unsupported); R6 QUSDC PASS + liquidity WARN (expected); W1–W6 all PASS on mainnet, with confirmation times recorded.

---

## 5. Which hackathon track: **Commerce & Real World**

QIE's tracks and their own example lists:
- **Commerce & Real World**: *Merchant Payments, Invoicing, Ticketing, POS, Supply Chain, Subscriptions.*
- **DeFi & Financial Infrastructure**: *Lending, Savings, Stablecoin Payroll, Remittance Rails, Tokenized Assets, Treasury.*

Tidewire touches both, but **Commerce & Real World** is the stronger fit:
1. Tidewire's core screens (invoices, payment links, public checkout, receipts) are literally that track's listed examples, while payouts are the second half of the product.
2. Judges in the DeFi track will compare against lending and yield protocols with deep on-chain logic; Tidewire's strength is real-world business workflow, not DeFi mechanics.
3. The judging criteria (real-world usefulness, product quality & UX, adoption potential) favour a business tool with real users.
4. The overall prizes and the "Most Traction" special award are open to every track, so the category choice doesn't limit the big prizes.

**Pitch line for the submission:** *"Tidewire brings real business invoicing and contractor payouts onto QIE, with QUSDC settlement, QIE Wallet checkout and verifiable on-chain receipts."*