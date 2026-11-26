import path from 'node:path';
import { defineProject } from 'vitest/config';

export default defineProject({
  resolve: { alias: { '@': path.resolve(import.meta.dirname) } },
  // tsconfig keeps `jsx: preserve` for Next; tests that render components need the automatic runtime.
  oxc: { jsx: { runtime: 'automatic' } },
  test: {
    name: 'web',
    environment: 'node',
    // Integration tests run the real route handlers and Better Auth against the TEST database
    // (the same setup as the core and db projects: it refuses to run on the dev database).
    globalSetup: ['../../packages/db/test/global-setup.ts'],
    testTimeout: 90_000,
    hookTimeout: 120_000,
  },
});
