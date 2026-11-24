# Tidewire: Blockchain Architecture

> Network: QIE Blockchain (EVM-compatible). Tooling: Hardhat 2 + viem + OpenZeppelin 5.1. Solidity 0.8.24, `evmVersion: "paris"`.
> Location: `packages/contracts`. The reference contract below **compiles successfully** with that configuration.

---

## 1. Networks (from docs.qie.digital, "Access Mainnet or Testnet")

**Tidewire uses QIE Mainnet only. No testnet.** Local development uses the in-process Hardhat chain (31337) with `MockUSDC`; production uses QIE Mainnet with real QUSDC.

| | QIE Mainnet (production) | Local Hardhat (development) |
|---|---|---|
| Chain ID | **1990** (`0x7c6`) | **31337** |
| Native symbol | QIEV3 in docs, QIE in wallets | ETH (mock) |
| RPCs | `https://rpc1mainnet.qie.digital/`, `rpc2mainnet`, `rpc3mainnet`, `rpc4mainnet`, `rpc5mainnet` | `http://127.0.0.1:8545` |
| Explorer | `https://mainnet.qie.digital/` | n/a |
| Settlement token | real QUSDC | `MockUSDC` |

Hardhat config uses `rpc5mainnet` by default (the fastest in the 24 Nov 2026 probe) and reads an override from `QIE_MAINNET_RPC`. The app uses viem `fallback()` over all RPCs and must not depend on rpc1 alone.

---

## 2. Settlement asset: QUSDC (confirmed on the explorer on 24 Nov 2026)

Read from QIE's Blockscout API (`mainnet.qie.digital/api/v2`):

| Fact | Value |
|---|---|
| Address | `0x3F43DA82eC9A4f5285F10FaF1F26EcA7319E5DA5` |
| Symbol / decimals | QUSDC / **6** |
| Source | **Verified**, Solidity 0.8.20, EVM `berlin`, no proxy |
| Functions | standard ERC-20 + AccessControl; `mint`/`burn` restricted to `VAULT_ROLE`; **no pause, blacklist or upgrade** |
| Supply / holders | ~8,929 QUSDC / 107 holders (very low liquidity; see QIE_FEASIBILITY.md §3.1) |
| Backing | WUSDC `0xA6d5BadE588699aD37dc29110aca0852575e26cb` supply ≈ QUSDC supply |

⚠️ **Impersonators exist:** other mainnet tokens also use the symbol "QUSDC" (e.g. "QIE USDC (Mock)" at `0x88aBC76fd8e3d725139Ecc6BB75582aA3f14ec2D` and `0xc2e433C144B934368640804402cB48924289CB30`). **Always identify the token by address.** The UI shows the address next to the symbol on checkout.

**Pre-deploy checklist (still required on launch day):**
1. Run `scripts/feasibility.ts --network qieMainnet` (R6 checks code, symbol, decimals, supply, backing).
2. Make a 0.01 QUSDC transfer between two of your own wallets and see it in the explorer.
3. Confirm with the QIE team (Telegram/Discord) that this is the canonical QUSDC, and screenshot the answer into PROGRESS_LOG.
4. Document exactly how a new user obtains QUSDC (bridge → WUSDC → mint) for the "Get QUSDC" help flow.

**Local development:** deploy `MockUSDC` (6 dp, open mint, local Hardhat only, never on mainnet).

### Network facts (explorer, 24 Nov 2026)
Mainnet block time ~3.6 s, block gas limit 4,294,967,295, EIP-1559 base fee 1 gwei, ~2,369 tx/day. Measured gas on the Tidewire contracts: `pay` 101,116 · `payout` 96,677 · `batchPayout(200)` 10,157,893 (0.24% of a block). Full report: QIE_FEASIBILITY.md.

## 3. What goes on-chain and what doesn't

| On-chain | Off-chain (Postgres) |
|---|---|
| Token movements payer→merchant, sender→recipient, fee→treasury | Names, emails, invoice contents, line items, notes, countries |
| `ref` (random 32 bytes, meaningless to outsiders) | Mapping ref → payment/invoice/link |
| Amounts, fees, addresses | Approval decisions, roles, audit logs |
| Events for indexing and public verification | Ledger |

**No personal or business data goes on-chain.** A ref is random, not a hash of an invoice number or email.

---

## 4. Contract design: `TidewireRouter`

**Properties**
- **Non-custodial:** every function pulls from `msg.sender` and pushes to the beneficiary and fee recipient in the same tx. It holds no balance between txs. `rescueTokens` exists only for tokens sent to it by mistake.
- **Fee caps:** `MAX_FEE_BPS = 100` (1%) is a constant, so the owner can't exceed it. The collection fee is deducted from the merchant's receipt; the payout fee is charged on top to the sender.
- **Replay protection:** `usedKeys[keccak256(kind, ref, …params)]`. Keys include the beneficiary, token and amount (and sender for payouts). A front-runner who copies a ref with **different** params can't block the real payment; one who copies it with the **same** params has simply paid the merchant.
- **Token allowlist:** only tokens set by the owner (QUSDC on mainnet, MockUSDC on local Hardhat).
- **Safety:** `ReentrancyGuard`, `Pausable` (owner pauses in an emergency), `Ownable2Step` (ownership transfer needs acceptance), `SafeERC20`, custom errors, zero-address/zero-amount/zero-ref checks, `MAX_BATCH_SIZE = 200`.
- **Fee rounding:** floor, which favours the payer. The off-chain `mulBps` must be identical.
- **Not upgradeable** (simpler to audit). A new version is a new deployment; the indexer tracks multiple router addresses.

**Events (the indexer's input)**
```solidity
event PaymentSettled(bytes32 indexed ref, address indexed payer, address indexed merchant, address token, uint256 amount, uint256 fee);
event PayoutSettled(bytes32 indexed ref, address indexed sender, address indexed recipient, address token, uint256 amount, uint256 fee, bytes32 batchRef);
event BatchSettled(bytes32 indexed batchRef, address indexed sender, address token, uint256 totalAmount, uint256 totalFee, uint256 count);
```

### 4.1 Reference implementation (`contracts/TidewireRouter.sol`)

```solidity
// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Ownable, Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @title Tidewire settlement router (QIE Blockchain)
/// @notice Non-custodial: every function moves tokens directly from the caller to the
///         beneficiary (and the fee to the fee recipient) in the same transaction. The
///         router never holds a balance between transactions.
/// @dev    Off-chain records are linked to on-chain settlement through `ref` (bytes32).
///         Replay protection is keyed on (ref, beneficiary, token, amount[, sender]) so a
///         front-runner who copies a ref with different parameters cannot block the
///         legitimate payment, and an identical payment can never be executed twice.
contract TidewireRouter is Ownable2Step, Pausable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    uint16 public constant MAX_FEE_BPS = 100; // hard cap: 1.00%
    uint16 public constant BPS_DENOMINATOR = 10_000;
    uint256 public constant MAX_BATCH_SIZE = 200;

    /// @notice Fee on merchant collections (invoices, payment links), in basis points.
    uint16 public collectionFeeBps;
    /// @notice Fee on business payouts, in basis points.
    uint16 public payoutFeeBps;
    address public feeRecipient;

    mapping(address token => bool allowed) public allowedTokens;
    mapping(bytes32 key => bool used) public usedKeys;

    event PaymentSettled(
        bytes32 indexed ref,
        address indexed payer,
        address indexed merchant,
        address token,
        uint256 amount,
        uint256 fee
    );
    event PayoutSettled(
        bytes32 indexed ref,
        address indexed sender,
        address indexed recipient,
        address token,
        uint256 amount,
        uint256 fee,
        bytes32 batchRef
    );
    event BatchSettled(
        bytes32 indexed batchRef, address indexed sender, address token, uint256 totalAmount, uint256 totalFee, uint256 count
    );
    event TokenAllowed(address indexed token, bool allowed);
    event FeesUpdated(uint16 collectionFeeBps, uint16 payoutFeeBps);
    event FeeRecipientUpdated(address indexed feeRecipient);
    event TokensRescued(address indexed token, address indexed to, uint256 amount);

    error TokenNotAllowed(address token);
    error ZeroAddress();
    error ZeroAmount();
    error ZeroRef();
    error AlreadySettled(bytes32 ref);
    error FeeTooHigh(uint16 bps);
    error LengthMismatch();
    error BatchTooLarge(uint256 size);
    error EmptyBatch();

    constructor(address initialOwner, address initialFeeRecipient, uint16 initialCollectionFeeBps, uint16 initialPayoutFeeBps)
        Ownable(initialOwner)
    {
        if (initialFeeRecipient == address(0)) revert ZeroAddress();
        _setFees(initialCollectionFeeBps, initialPayoutFeeBps);
        feeRecipient = initialFeeRecipient;
        emit FeeRecipientUpdated(initialFeeRecipient);
    }

    // ---------------------------------------------------------------------
    // Payments
    // ---------------------------------------------------------------------

    /// @notice Pay a merchant (invoice or payment link). Caller must approve `amount` first.
    function pay(bytes32 ref, address token, address merchant, uint256 amount) external nonReentrant whenNotPaused {
        _validate(ref, token, merchant, amount);
        _consume(keccak256(abi.encode("PAY", ref, merchant, token, amount)), ref);

        uint256 fee = _fee(amount, collectionFeeBps);
        IERC20(token).safeTransferFrom(msg.sender, merchant, amount - fee);
        if (fee > 0) IERC20(token).safeTransferFrom(msg.sender, feeRecipient, fee);

        emit PaymentSettled(ref, msg.sender, merchant, token, amount, fee);
    }

    /// @notice Business pays a single recipient. Recipient receives `amount`; the fee is charged on top.
    function payout(bytes32 ref, address token, address recipient, uint256 amount) external nonReentrant whenNotPaused {
        _validate(ref, token, recipient, amount);
        _consume(keccak256(abi.encode("PAYOUT", ref, msg.sender, recipient, token, amount)), ref);

        uint256 fee = _fee(amount, payoutFeeBps);
        IERC20(token).safeTransferFrom(msg.sender, recipient, amount);
        if (fee > 0) IERC20(token).safeTransferFrom(msg.sender, feeRecipient, fee);

        emit PayoutSettled(ref, msg.sender, recipient, token, amount, fee, bytes32(0));
    }

    /// @notice Business pays many recipients in one transaction. All-or-nothing.
    function batchPayout(
        bytes32 batchRef,
        address token,
        bytes32[] calldata refs,
        address[] calldata recipients,
        uint256[] calldata amounts
    ) external nonReentrant whenNotPaused {
        uint256 n = recipients.length;
        if (n == 0) revert EmptyBatch();
        if (n > MAX_BATCH_SIZE) revert BatchTooLarge(n);
        if (refs.length != n || amounts.length != n) revert LengthMismatch();
        if (batchRef == bytes32(0)) revert ZeroRef();
        if (!allowedTokens[token]) revert TokenNotAllowed(token);
        _consume(keccak256(abi.encode("BATCH", batchRef, msg.sender, token)), batchRef);

        uint256 total;
        uint256 totalFee;
        for (uint256 i; i < n; ++i) {
            totalFee += _batchLine(batchRef, token, refs[i], recipients[i], amounts[i]);
            total += amounts[i];
        }
        if (totalFee > 0) IERC20(token).safeTransferFrom(msg.sender, feeRecipient, totalFee);

        emit BatchSettled(batchRef, msg.sender, token, total, totalFee, n);
    }

    // ---------------------------------------------------------------------
    // Views
    // ---------------------------------------------------------------------

    function quoteCollection(uint256 amount) external view returns (uint256 fee, uint256 merchantReceives) {
        fee = _fee(amount, collectionFeeBps);
        merchantReceives = amount - fee;
    }

    function quotePayout(uint256 amount) external view returns (uint256 fee, uint256 senderPays) {
        fee = _fee(amount, payoutFeeBps);
        senderPays = amount + fee;
    }

    // ---------------------------------------------------------------------
    // Admin
    // ---------------------------------------------------------------------

    function setTokenAllowed(address token, bool allowed) external onlyOwner {
        if (token == address(0)) revert ZeroAddress();
        allowedTokens[token] = allowed;
        emit TokenAllowed(token, allowed);
    }

    function setFees(uint16 newCollectionFeeBps, uint16 newPayoutFeeBps) external onlyOwner {
        _setFees(newCollectionFeeBps, newPayoutFeeBps);
    }

    function setFeeRecipient(address newRecipient) external onlyOwner {
        if (newRecipient == address(0)) revert ZeroAddress();
        feeRecipient = newRecipient;
        emit FeeRecipientUpdated(newRecipient);
    }

    function pause() external onlyOwner {
        _pause();
    }

    function unpause() external onlyOwner {
        _unpause();
    }

    /// @notice Recover tokens sent to the router by mistake. The router holds no user funds by design.
    function rescueTokens(address token, address to, uint256 amount) external onlyOwner {
        if (to == address(0)) revert ZeroAddress();
        IERC20(token).safeTransfer(to, amount);
        emit TokensRescued(token, to, amount);
    }

    // ---------------------------------------------------------------------
    // Internal
    // ---------------------------------------------------------------------

    function _validate(bytes32 ref, address token, address beneficiary, uint256 amount) private view {
        if (ref == bytes32(0)) revert ZeroRef();
        if (!allowedTokens[token]) revert TokenNotAllowed(token);
        if (beneficiary == address(0)) revert ZeroAddress();
        if (amount == 0) revert ZeroAmount();
    }

    function _batchLine(bytes32 batchRef, address token, bytes32 ref, address recipient, uint256 amount)
        private
        returns (uint256 fee)
    {
        _validate(ref, token, recipient, amount);
        _consume(keccak256(abi.encode("PAYOUT", ref, msg.sender, recipient, token, amount)), ref);
        fee = _fee(amount, payoutFeeBps);
        IERC20(token).safeTransferFrom(msg.sender, recipient, amount);
        emit PayoutSettled(ref, msg.sender, recipient, token, amount, fee, batchRef);
    }

    function _consume(bytes32 key, bytes32 ref) private {
        if (usedKeys[key]) revert AlreadySettled(ref);
        usedKeys[key] = true;
    }

    function _fee(uint256 amount, uint16 bps) private pure returns (uint256) {
        return (amount * bps) / BPS_DENOMINATOR; // rounds down in the payer's favour
    }

    function _setFees(uint16 c, uint16 p) private {
        if (c > MAX_FEE_BPS) revert FeeTooHigh(c);
        if (p > MAX_FEE_BPS) revert FeeTooHigh(p);
        collectionFeeBps = c;
        payoutFeeBps = p;
        emit FeesUpdated(c, p);
    }
}
```

### 4.2 `contracts/test/MockUSDC.sol` (local Hardhat only)

```solidity
// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @notice Test/development stand-in for QUSDC (6 decimals). NEVER deploy to mainnet.
contract MockUSDC is ERC20 {
    constructor() ERC20("Mock QUSDC", "mQUSDC") {}

    function decimals() public pure override returns (uint8) {
        return 6;
    }

    /// @dev Open mint: test networks only.
    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}
```

### 4.3 Hardhat config essentials

```ts
solidity: { version: "0.8.24", settings: { optimizer: { enabled: true, runs: 200 }, evmVersion: "paris" } },
networks: {
  hardhat:    { chainId: 31337, mining: { auto: true, interval: <TIDEWIRE_MINING_INTERVAL_MS, 0 in tests, 1000 for `pnpm chain:node`> } },   // local development; no testnet is used
  localhost:  { url: "http://127.0.0.1:8545", chainId: 31337 },
  qieMainnet: { url: process.env.QIE_MAINNET_RPC ?? "https://rpc5mainnet.qie.digital/", chainId: 1990, accounts: key ? [key] : [] },
},
etherscan: { apiKey: { qieMainnet: "<placeholder>" }, customChains: [ /* qieMainnet → https://mainnet.qie.digital/api (Blockscout) */ ] },
```
Notes from building the reference and M1:
- **Hardhat 2.29.x** (not 2.22): the current `hardhat-viem`, `hardhat-verify` and `hardhat-network-helpers` 2.x releases require Hardhat ≥ 2.26. The package is **CommonJS** (Hardhat 2 loads its config with ts-node), so `packages/contracts/tsconfig.json` uses `module: commonjs` instead of the shared Bundler settings.
- TypeScript: the monorepo pins **5.9.x** (approved in M0); ts-node works with it. The older note "pin 5.6.x" was about avoiding TypeScript 7.
- pnpm 12 blocks dependency build scripts by default; `keccak` and `secp256k1` (optional native speedups with pure-JS fallbacks) are denied in `pnpm-workspace.yaml`.
- `solidity-coverage` needs `SOLIDITY_COVERAGE=true` when used with hardhat-viem; `pnpm contracts:coverage` sets it and enforces 100% on `TidewireRouter.sol`.
- `scripts/feasibility.ts` in the package is a byte-identical copy of `reference-scripts/feasibility.ts`; it is excluded from `tsc`, ESLint and Prettier because it is never edited (it runs under ts-node transpile-only).
- If the compiler download from binaries.soliditylang.org is blocked on your network, add the `solc@0.8.24` npm package and override `TASK_COMPILE_SOLIDITY_GET_SOLC_BUILD` to point at `node_modules/solc/soljson.js`.
- An earlier version of `batchPayout` hit "Stack too deep"; the per-line logic is now in `_batchLine()`. Don't inline it back.

---

## 5. Contract tests (`packages/contracts/test/TidewireRouter.test.ts`, hardhat-viem + chai)

Each bullet is at least one `it(...)`:
- **Deploy:** owner, feeRecipient and fees set; constructor reverts on fee > 100 and zero recipient.
- **pay:** merchant gets `amount − fee`, treasury gets `fee`, the router balance stays 0, the event has exact args; with fee 0 only one transfer happens.
- **pay reverts:** token not allowed, zero amount, zero ref, zero merchant, insufficient allowance, paused.
- **Replay:** an identical `pay` reverts `AlreadySettled`; the same ref with a different amount **succeeds** (front-run resistance).
- **payout:** the recipient gets the full `amount`; the sender is debited `amount + fee`; event args are correct.
- **batchPayout:** 3 lines → each recipient is paid, one fee transfer of the summed fee, N `PayoutSettled` + 1 `BatchSettled`; reverts on empty, >200, length mismatch, duplicate batchRef, any bad line (whole batch reverts, no partial state).
- **Admin:** only the owner can `setFees`, `setTokenAllowed`, `setFeeRecipient`, `pause`, `rescueTokens`; `setFees(101, 0)` reverts; two-step ownership works.
- **Randomized (fuzz-style):** 200 iterations of random amount (1 … 10^12) and bps (0 … 100): `quoteCollection` equals `floor(a*b/10000)`; balances conserve (`payerΔ == merchantΔ + treasuryΔ`).
- **Gas snapshot:** log gas for `pay`, `payout` and `batchPayout(10/50/200)` and record it in PROGRESS_LOG; 200 must fit under the QIE block gas limit (check `eth_getBlockByNumber('latest').gasLimit` on mainnet with the read-only feasibility run).

Coverage target: 100% lines and branches on `TidewireRouter.sol` (`npx hardhat coverage` via `solidity-coverage`).

---

## 6. Deployment

`packages/contracts/scripts/deploy.ts` (hardhat-viem):
1. Read `ROUTER_OWNER`, `FEE_RECIPIENT`, `COLLECTION_FEE_BPS` (default 50), `PAYOUT_FEE_BPS` (default 0), `SETTLEMENT_TOKEN`.
2. On the local chain (31337), if `SETTLEMENT_TOKEN` is unset → deploy MockUSDC. On mainnet, if `SETTLEMENT_TOKEN` is unset → **abort**, and MockUSDC is never deployed to mainnet.
3. Deploy `TidewireRouter(deployer, feeRecipient, collectionBps, payoutBps)`: **the deployer is the constructor's initial owner**, because only the owner can call `setTokenAllowed` in the next step. (These are the exact constructor arguments needed to verify the source.)
4. `setTokenAllowed(token, true)`; if the final owner ≠ deployer → `transferOwnership(owner)` (the owner must then call `acceptOwnership`; until it does, the deployer remains owner and `ownershipPending` is true). The script re-reads the on-chain state and fails if anything differs from the plan.
5. Write `deployments/{chainId}.json` `{ chainId, network, router, token{address,symbol,decimals,isMock}, deployBlock, txHash, deployer, owner, ownershipPending, feeRecipient, collectionFeeBps, payoutFeeBps, constructorArgs, commit, dirty }` and regenerate `packages/chain/src/addresses.ts`. On mainnet the record includes the source `commit` (and warns when `contracts/` has uncommitted changes); on the local chain `commit` is null and the generated `deployBlock` is 0 (the local chain is ephemeral, so the indexer scans it from genesis). `deployments/1990.json` is committed; the local `31337.json` is gitignored.
6. Print explorer links.

**Mainnet safety rules enforced by the script** (all unit-tested): `SETTLEMENT_TOKEN` must be set **and equal the canonical QUSDC**, and the token must pass an on-chain check (code, symbol `QUSDC`, 6 decimals); `ROUTER_OWNER` and `FEE_RECIPIENT` must be named explicitly (nothing defaults to the deployer); the owner must not be the deployer unless `ALLOW_DEPLOYER_AS_OWNER=1`; a second router is refused when `deployments/1990.json` exists unless `DEPLOY_FORCE_NEW=1`; the deployer needs at least 0.05 QIE; a 10-second countdown lets you press Ctrl+C before the first transaction; MockUSDC is never deployed.

**Key handling:** the deployer key comes from `DEPLOYER_PRIVATE_KEY` in the **shell environment only** (never `.env` committed, never in the web/worker env; the separate, QIE-only gas-drip key is the one documented exception, see SYSTEM_ARCHITECTURE.md ADR-005). For mainnet, the router **owner** should be a separate wallet (ideally hardware). The fee recipient is a plain treasury wallet. Store the deployer key in a password manager and drain it after deployment.

**Verification:** the QIE explorer is **Blockscout**, so use `@nomicfoundation/hardhat-verify` with `etherscan.customChains`: `{ network: 'qieMainnet', chainId: 1990, urls: { apiURL: 'https://mainnet.qie.digital/api', browserURL: 'https://mainnet.qie.digital' } }` (an apiKey is usually not required by Blockscout, so any placeholder string works). Run it with `pnpm --filter @tidewire/contracts verify:router` (reads `deployments/1990.json` for the exact constructor arguments; no key needed) or by hand with `npx hardhat verify --network qieMainnet <addr> <args>`. If unsupported, use the explorer's manual verification with `npx hardhat flatten contracts/TidewireRouter.sol`, compiler 0.8.24, optimizer 200, EVM `paris`. Record what worked.

---

## 7. App-side chain integration (`packages/chain`)

- `chains.ts`: `defineChain` for qieMainnet (1990) plus hardhat (31337) for local. No testnet.
- `clients.ts`: `publicClient(chainId)` with `fallback(http(...))` over all RPCs, retries 2, timeout 10s.
- `abi.ts`: `as const` ABIs exported from the Hardhat artifacts by `pnpm contracts:export-abi`.
- `addresses.ts`: generated; `{ [chainId]: { router, token: { symbol, address, decimals }, deployBlock } }`.
- `explorer.ts`: `txUrl(chainId, hash)`, `addressUrl(chainId, addr)`.

**Wallet connection (browser), per QIE's wallet integration guide:**
- wagmi `createConfig` with the `injected()` connector (EIP-6963 discovery). Show **QIE Wallet** first when `info.rdns === 'me.qiewallet'`; `window.qie` is QIE Wallet's dedicated provider; MetaMask is allowed as a fallback.
- Switch chain with `wallet_switchEthereumChain` (`0x7c6`); on `4902` → `wallet_addEthereumChain` with name, RPCs, explorer and native currency.
- Compare chain IDs as numbers (the wallet returns lowercase hex).- `4001` = the user rejected: show a calm message and don't log it as an error.

**Checkout tx flow (client):**
1. `allowance(payer, router)`. If < amount → `approve(router, amount)` (exact amount, **not** unlimited) → wait for the receipt.
2. `simulateContract(pay, args)` → then `writeContract`. Surface decoded custom errors (e.g. `AlreadySettled`, `EnforcedPause`) as friendly copy.
3. Immediately POST the hash to `/submitted`; poll the payment status every 3s.
4. Pre-flight checks before step 1: the payer has ≥ amount QUSDC, and enough native QIE for network fees (else link to "How to get QIE").

**QIE Oracle (required integration, built in M10):** QIE publishes oracle contracts on QIE Layer 1, including a QIE Native feed at `0x3Bc617cF3A4Bb77003e4c556B87b13D556903D17`. The docs page doesn't state the interface, network or decimals. Before use: read the oracle "Smart Contract Integration" page, call it on mainnet, and confirm `decimals()` and freshness. Use it **only** to show the estimated network fee in USD. Never use it for payment amounts. If it's stale (> 1h) or reverts, hide the USD estimate at runtime (the integration itself stays required).

---

## 8. Indexer specifics

- Events are fetched with `getLogs({ address: routers, events: [PaymentSettled, PayoutSettled, BatchSettled], fromBlock, toBlock })`.
- **QIE RPCs reject `eth_getLogs` spans over 10,000 blocks** (measured on all 5 mainnet RPCs, 24 Nov 2026). Never request more than 10,000 blocks per call; `INDEXER_MAX_RANGE` defaults to 2000 and must stay ≤ 10000.
- RPC order for the viem `fallback()`: rpc5, rpc1, rpc2, rpc3, rpc4 (see QIE_ECOSYSTEM.md §1).
- **Local node:** configure the Hardhat network with `mining: { auto: true, interval: 1000 }` (used by `pnpm chain:node`) so blocks are mined every ~1 s as well as on every transaction. The indexer keeps `CONFIRMATIONS=3` locally, so the local code path matches production. (The standalone feasibility script mines extra blocks itself with `hardhat_mine` and is unaffected.)
- `CONFIRMATIONS` env (default 3). Measure QIE block time and reorg behaviour on mainnet (read-only feasibility run) and record them; adjust.
- Block timestamps come from `getBlock` (cached per block).
- On RPC error: back off exponentially (max 30s), rotate RPCs, halve the range.
- Health metrics: `lastBlock`, `head`, `lag`, `lastTickAt` → `/admin/health`.

---

## 9. Emergency procedures (runbook in SECURITY_AND_COMPLIANCE.md §8)
1. Owner calls `pause()` → all pay/payout/batch revert with `EnforcedPause`. The app shows a maintenance banner (`/public/config` reads `paused()`).
2. Investigate; if the contract is at fault, deploy a new router, allowlist the token, and point `addresses.ts` at it; the indexer keeps the old router in its list for history.
3. Since the router holds no funds, a pause stops new risk immediately; there's nothing to drain.