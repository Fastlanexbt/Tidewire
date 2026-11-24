import type { HardhatUserConfig } from "hardhat/config";
import "@nomicfoundation/hardhat-viem";

// Deployer key comes from the shell environment only. Never put it in a committed file.
const key = process.env.DEPLOYER_PRIVATE_KEY as `0x${string}` | undefined;

const config: HardhatUserConfig = {
  solidity: {
    version: "0.8.24",
    settings: { optimizer: { enabled: true, runs: 200 }, evmVersion: "paris" },
  },
  networks: {
    // Tidewire uses QIE Mainnet only. Local development = in-process Hardhat (31337). No testnet.
    hardhat: { chainId: 31337 },
    qieMainnet: {
      url: process.env.QIE_MAINNET_RPC ?? "https://rpc1mainnet.qie.digital/",
      chainId: 1990,
      accounts: key ? [key] : [],
    },
  },
};

export default config;
