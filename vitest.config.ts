import { defineConfig } from 'vitest/config';

// Vitest workspace: every app and package that has its own vitest.config.ts is a project.
// tools/qie-probe, reference-contracts and reference-scripts are not included.
export default defineConfig({
  test: {
    // The integration tests share ONE hosted test database (about half a second per query from a developer machine):
    // more than a few test files at once and the slowest queries start timing out. Four is the measured sweet spot.
    maxWorkers: 4,
    projects: ['apps/*/vitest.config.{ts,mts}', 'packages/*/vitest.config.{ts,mts}'],
  },
});
