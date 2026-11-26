import { defineProject } from 'vitest/config';

/**
 * The end-to-end chain suite (M6): a real Hardhat node mining every ~1 s, the real contracts, the real worker code
 * (indexer and jobs' handlers) and the TEST database. Run alone with `pnpm exec vitest run --project e2e-chain`.
 */
export default defineProject({
  test: {
    name: 'e2e-chain',
    environment: 'node',
    include: ['test/e2e-chain/**/*.test.ts'],
    globalSetup: ['test/e2e-chain/global-setup.ts'],
    testTimeout: 600_000,
    hookTimeout: 300_000,
    // One chain, one database: the scenarios run in order.
    fileParallelism: false,
  },
});
