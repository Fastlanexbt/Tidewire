# Tidewire: Embedded-wallet provider research (M3)

> Researched 24 Nov 2026 from each provider's **own current documentation and pricing pages** (links per row). Nothing here was run: no account, API key or SDK was used, so every capability below is **what the docs say**, not something I tested. Where a page was silent I say "not stated". Provider marketing claims (especially "non-custodial") are the vendor's own and are marked as such.
>
> **Status (25 Nov 2026): DEFERRED, after hackathon.** The founder decided the embedded wallet, the gas drip and the dev-only test wallet are not part of the hackathon (see `HACKATHON_SCOPE.md`). This research is kept for later; no embedded-wallet provider is integrated and the recommendation below has not been approved yet.

## The question

ACCOUNT_TYPES §4.1 and Prompt 4: which provider supports **(a)** a custom EVM chain with ID **1990**, **(b)** a **local chain (31337)** or a configurable RPC, **(c)** a **non-custodial** model, **(d)** **private-key export**? Plus the question that decides the integration cost: **(e)** can the wallet be tied to our own Better Auth user without a second login?

## Summary

| | Privy | Dynamic | thirdweb in-app wallets | Web3Auth (now "MetaMask Embedded Wallets") |
|---|---|---|---|---|
| **(a) Custom EVM chain, ID 1990** | Yes. "Privy embedded wallets can support any EVM-compatible chain"; define it with viem `defineChain` (name, chain ID, native currency, RPC URLs, explorer) and pass it in `supportedChains` | Yes. Pass `evmNetworks` overrides (`chainId`, `networkId`, `name`, `nativeCurrency`, `rpcUrls`, `blockExplorerUrls`, `iconUrls`) | Yes. "The thirdweb SDK works with any EVM chain"; `defineChain({ id, rpc })` (in-app wallets on a custom chain are **not explicitly** mentioned) | Yes. `chainConfig` with `chainNamespace`, hex `chainId`, `rpcTarget` (in code, or in the dashboard) |
| **(b) Local 31337 / configurable RPC** | A custom RPC URL is supported (`rpcUrls`, `addRpcUrlOverrideToChain`). **`127.0.0.1` is not mentioned either way** | Custom `rpcUrls` supported. **Localhost not mentioned** | `rpc` accepts "custom RPC endpoints". **Localhost not mentioned.** The FAQ warns its crypto libraries are unsupported on non-secure `http://` origins (localhost counts as secure in browsers, but untested) | `rpcTarget` is any URL. **Localhost not mentioned** |
| **(c) Non-custodial** | Vendor says non-custodial by default: key generated in a TEE (Amazon Nitro Enclave), split with Shamir's Secret Sharing, shares held by the enclave and Privy's auth service; the key is rebuilt in memory only to sign. An on-device mode also exists | Vendor says 2-of-2 TSS-MPC (user device + Fireblocks infrastructure); "the full key never exists". (Dynamic is now part of Fireblocks.) | Vendor says non-custodial ("only users can access their full keys"). Docs describe an enclave model ("never leaving its secure confines") and an earlier threshold-sharding model; **which applies to every in-app wallet today is not clear** | Vendor says MPC. Docs list "MPC TSS for web and mobile" as **Enterprise-only** on the pricing page, so what the free/Growth tiers use is **not stated** there |
| **(d) Key export** | **Yes.** `exportWallet()` opens a modal where the user copies the full key; a programmatic HPKE export also exists | **Yes**, on by default, can be switched off in the dashboard; export UI runs in an isolated iframe. (Docs disagree on whether the full key is rebuilt during export) | **Yes**, user-initiated from the Connect modal ("Manage Wallet" → export). **Not possible programmatically** (by design) | **Yes.** Manual export "is always available through the built-in wallet interface"; programmatic export is optional and off unless you enable it |
| **(e) Tie to our Better Auth user (custom JWT)** | "Custom authentication" with a JWKS endpoint, but you must **"request access"** in the dashboard (another provider's docs describe it as an Enterprise feature; I could not confirm Privy's plan from Privy's own page) | "Bring your own Auth": **Enterprise feature for live environments**; sandbox can test it free | `jwt` strategy (OIDC/JWKS URI + AUD set in the dashboard), or `auth_endpoint`. **"Custom In-App Wallet Auth" is on the Growth plan, $99/month** | Custom JWT connection (JWKS). **Growth plan, $69/month** ("No" on the free Base plan) |
| **Pricing (hackathon-relevant)** | Free to 499 MAU, then $299/month | Sandbox free; Growth $249/month (5,000 MAU) | First 1,000 wallets free, $0.015/MAU after; Growth $99/month | Base free to 1,000 MAW; Growth $69/month |

## Evidence

**Privy**
- Custom chains: https://docs.privy.io/basics/react/advanced/configuring-evm-networks.md ("At minimum, you must provide the network's name and chain ID, native currency, RPC URLs, and a blockexplorer URL"; switching to a chain not in `supportedChains` throws; Privy's default RPCs are rate limited).
- Key export: https://docs.privy.io/wallets/wallets/export and https://docs.privy.io/wallets/wallets/programmatic-export
- Key model: https://docs.privy.io/security/security-faqs and https://docs.privy.io/security/wallet-infrastructure/secure-enclaves ; blog: https://privy.io/blog/how-privy-embedded-wallets-work
- Custom auth: https://docs.privy.io/authentication/user-authentication/jwt-based-auth/setup.md ("Request access to Custom authentication")
- Pricing: https://www.privy.io/pricing

**Dynamic**
- Custom networks: https://www.dynamic.xyz/docs/react/chains/adding-custom-networks.md
- Key model / export: https://www.dynamic.xyz/docs/react/wallets/embedded-wallets/mpc/import-export , https://www.dynamic.xyz/features/key-management , https://www.fireblocks.com/report/compare-embedded-wallet-recovery
- Bring your own auth ("Enterprise feature", live environments): https://www.dynamic.xyz/docs/overview/authentication/bring-your-own-auth.md
- Pricing: https://www.fireblocks.com/dynamic-pricing

**thirdweb**
- Chains: https://portal.thirdweb.com/typescript/v5/chain
- Export / non-custodial / limits: https://portal.thirdweb.com/wallets/faq , https://portal.thirdweb.com/wallets/export-private-key
- Security model: https://portal.thirdweb.com/wallets/security , https://portal.thirdweb.com/connect/in-app-wallet/how-it-works
- Custom JWT: https://portal.thirdweb.com/connect/in-app-wallet/custom-auth/custom-jwt-auth-server , https://portal.thirdweb.com/changelog/embedded-wallets-now-work-with-any-authentication-method
- Pricing: https://thirdweb.com/pricing

**Web3Auth / MetaMask Embedded Wallets**
- Custom chains: https://docs.metamask.io/embedded-wallets/connect-blockchain/custom-chains and https://docs.metamask.io/embedded-wallets/dashboard/advanced/custom-chains.md
- Key export: https://docs.metamask.com/embedded-wallets/dashboard/advanced/key-export/
- Custom JWT: https://docs.metamask.com/embedded-wallets/authentication/custom-connections/custom-jwt/
- Pricing: https://web3auth.io/pricing.html

## What the evidence does and does not settle

1. **All four meet (a) and (d) on paper.** None is ruled out by chain 1990 or key export.
2. **Nobody documents `127.0.0.1` / chain 31337.** All four accept an arbitrary chain ID and RPC URL, which is the best the docs can say. Only a spike can answer it. Until one passes, the plan in ACCOUNT_TYPES §4.1 stands: **local development may need the dev-only injected test wallet** (Hardhat accounts) behind `DEV_TEST_WALLET_ENABLED`, which this milestone already builds.
3. **"Non-custodial" is a vendor claim for all four** and rests on trusting their enclave or MPC implementation. ACCOUNT_TYPES §4.1 requires documenting the key model in SECURITY_AND_COMPLIANCE.md before launch; none of this replaces an independent review.
4. **The deciding factor is (e).** Our users already authenticate with Better Auth. Without "bring your own auth", the provider runs its **own** login (usually an email code), so a user would log in to Tidewire and then verify their email **again** to unlock their wallet. Bringing our own auth removes that second login, but it is paid or gated at every provider.

## Recommendation

**thirdweb in-app wallets, with the `jwt` strategy fed by a Better Auth-issued JWT.**

Why, in order of weight:
1. **The only one where the no-second-login path is self-serve and priced publicly** ($99/month Growth, first 1,000 wallets free). Privy needs an access request, Dynamic needs Enterprise for live use, Web3Auth is cheaper ($69/month) but its MPC-TSS is Enterprise-only and I could not find what the lower tiers use.
2. Custom chain by chain ID and RPC (`defineChain({ id: 1990, rpc })`), key export in the wallet UI, and a documented enclave model ("never leaving its secure confines", "users can export their private key at any time").
3. It needs a JWKS endpoint from us; Better Auth's `jwt` plugin should provide one, **which I will verify against the installed version before relying on it.**

Costs and caveats I want you to see:
- **$99/month** for the Growth plan, needed even in development (custom auth is a Growth feature). Web3Auth Growth ($69) is the cheaper equivalent if cost dominates.
- thirdweb's own docs describe **two key models** (enclave, and an older threshold-sharding model); I would ask them in writing which applies to in-app wallets created today, and record the answer.
- Export is **UI-only** (no programmatic export), which is fine for us ("Profile → Wallets → Export").
- A single key is scoped per thirdweb client ID, so changing the client ID later would create new wallets for the same users.

**Zero-cost fallback (if you do not want to pay yet):** use the same provider (or **Privy**, free to 499 MAU) with **its own email-code login** and accept the second verification step. The wallet is still tied to the user by the signature the server already verifies in `POST /api/v1/wallets/embedded`, so switching to bring-your-own-auth later does not change our data model.

**Runner-up:** Privy (best-documented chain configuration, free tier, export modal and a TEE + Shamir model), if you would rather request custom-auth access than pay thirdweb.

## Proposed next step after you choose (about half a day)

1. A spike with the chosen provider: create a wallet for a test user, `defineChain` for **31337 at `http://127.0.0.1:8545`**, send a QUSDC `approve` on `pnpm chain:node`, then the same for **1990** (read-only until you approve a mainnet write). This answers (b) for real.
2. If 31337 works, the dev test wallet stays as a pure fallback; if not, it is the default local path.
3. Integrate: create the wallet after email verification, `POST /api/v1/wallets/embedded` (the server verifies a signature from it), "Profile → Wallets → Export", and record the key model in SECURITY_AND_COMPLIANCE.md.

## What I need from you

- Approve (or change) the provider.
- If thirdweb or Web3Auth: whether you are happy to pay for the Growth plan, or want the free two-login fallback first.
- A thirdweb (or chosen provider) **client ID** in your `.env` (public by design) and, for custom JWT, the JWKS URL we will expose. **I will not ask for any private key.**
