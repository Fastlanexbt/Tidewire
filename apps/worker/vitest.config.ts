import { defineProject } from 'vitest/config';

export default defineProject({
  test: {
    name: 'worker',
    environment: 'node',
    // The indexer and job tests run against the TEST database (same setup and safety checks as core and web).
    globalSetup: ['../../packages/db/test/global-setup.ts'],
    testTimeout: 90_000,
    hookTimeout: 120_000,
    // The end-to-end chain suite has its own project (vitest.e2e.config.ts).
    exclude: ['**/node_modules/**', 'test/e2e-chain/**'],
  },
});
