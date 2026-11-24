import { defineProject } from 'vitest/config';

export default defineProject({
  test: {
    name: 'core',
    environment: 'node',
    // Integration tests (ledger, state machine, idempotency) use the hosted Neon TEST database. The shared
    // global setup REFUSES to run unless TEST_DATABASE_URL is separate from DATABASE_URL, then migrates it.
    globalSetup: ['../db/test/global-setup.ts'],
    testTimeout: 90_000,
    hookTimeout: 120_000,
  },
});
