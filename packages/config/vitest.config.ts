import { defineProject } from 'vitest/config';

export default defineProject({
  test: {
    name: 'config',
    environment: 'node',
    // The ESLint config tests lint real files through the ESLint API, which takes a few seconds.
    testTimeout: 30_000,
  },
});
