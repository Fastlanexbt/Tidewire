import { defineConfig } from 'vitest/config';

// Vitest workspace: every app and package that has its own vitest.config.ts is a project.
// tools/qie-probe, reference-contracts and reference-scripts are not included.
export default defineConfig({
  test: {
    projects: ['apps/*/vitest.config.{ts,mts}', 'packages/*/vitest.config.{ts,mts}'],
  },
});
