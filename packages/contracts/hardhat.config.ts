import '@nomicfoundation/hardhat-viem';
import '@nomicfoundation/hardhat-verify';
import 'solidity-coverage';
import { task } from 'hardhat/config';
import type { HardhatUserConfig } from 'hardhat/config';
import { verifyToken } from './scripts/verify-token';

/**
 * Tidewire is mainnet-only: local development uses the Hardhat chain (31337) with MockUSDC;
 * production uses QIE Mainnet (1990) with real QUSDC. There is no testnet.
 *
 * The deployer key is read from the SHELL environment only (never from a committed file) and
 * is never printed.
 */
const rawKey = process.env.DEPLOYER_PRIVATE_KEY;
if (rawKey && !/^0x[0-9a-fA-F]{64}$/.test(rawKey)) {
  throw new Error(
    'DEPLOYER_PRIVATE_KEY must be a 0x-prefixed 32-byte hex key (the value is not shown).',
  );
}
const accounts = rawKey ? [rawKey] : [];

// `pnpm chain:node` sets this to 1000 so the local node mines every ~1 s (and on every
// transaction), matching the CONFIRMATIONS=3 code path used in production. Tests leave it unset.
const miningInterval = Number(process.env.TIDEWIRE_MINING_INTERVAL_MS ?? 0);

const config: HardhatUserConfig = {
  solidity: {
    version: '0.8.24',
    settings: { optimizer: { enabled: true, runs: 200 }, evmVersion: 'paris' },
  },
  networks: {
    hardhat: {
      chainId: 31337,
      mining: { auto: true, interval: Number.isFinite(miningInterval) ? miningInterval : 0 },
    },
    localhost: { url: 'http://127.0.0.1:8545', chainId: 31337 },
    qieMainnet: {
      // rpc5 was the fastest of the five public RPCs in the 24 Nov 2026 probe.
      url: process.env.QIE_MAINNET_RPC ?? 'https://rpc5mainnet.qie.digital/',
      chainId: 1990,
      accounts,
    },
  },
  // The QIE explorer is Blockscout; its Etherscan-style API needs no real key (confirmed by the probe).
  etherscan: {
    apiKey: { qieMainnet: 'blockscout-needs-no-key' },
    customChains: [
      {
        network: 'qieMainnet',
        chainId: 1990,
        urls: {
          apiURL: 'https://mainnet.qie.digital/api',
          browserURL: 'https://mainnet.qie.digital',
        },
      },
    ],
  },
  sourcify: { enabled: false },
  // The randomized and 200-line batch tests send many transactions.
  mocha: { timeout: 180_000 },
};

// Read-only token check: `pnpm exec hardhat verify-token <address> --network qieMainnet`.
task('verify-token', 'Read-only check of an ERC-20: code, symbol, decimals, totalSupply')
  .addPositionalParam('address', 'Token contract address')
  .setAction(async ({ address }: { address: string }, hre) => {
    const ok = await verifyToken(hre, address);
    if (!ok) process.exitCode = 1;
  });

export default config;
