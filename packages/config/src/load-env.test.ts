import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { findRepoRoot, loadRootEnv } from './index';

const KEYS = ['TIDEWIRE_TEST_A', 'TIDEWIRE_TEST_B'];

afterEach(() => {
  for (const k of KEYS) delete process.env[k];
});

function fakeRepo(envFile?: string): string {
  const root = mkdtempSync(path.join(tmpdir(), 'tidewire-env-'));
  writeFileSync(path.join(root, 'pnpm-workspace.yaml'), 'packages: []\n');
  mkdirSync(path.join(root, 'apps', 'web'), { recursive: true });
  if (envFile !== undefined) writeFileSync(path.join(root, '.env'), envFile);
  return root;
}

describe('loadRootEnv', () => {
  it('finds the repo root by walking up to pnpm-workspace.yaml', () => {
    const root = fakeRepo();
    expect(findRepoRoot(path.join(root, 'apps', 'web'))).toBe(root);
  });

  it('loads the root .env (including quoted values) without overriding variables already set', () => {
    process.env.TIDEWIRE_TEST_B = 'from-real-environment';
    const root = fakeRepo('TIDEWIRE_TEST_A="quoted value"\nTIDEWIRE_TEST_B=from-file\n');
    const result = loadRootEnv(path.join(root, 'apps', 'web'));
    expect(result.loaded).toBe(true);
    expect(process.env.TIDEWIRE_TEST_A).toBe('quoted value');
    expect(process.env.TIDEWIRE_TEST_B).toBe('from-real-environment');
  });

  it('reports loaded=false when there is no .env (for example the file was saved as "env")', () => {
    const root = fakeRepo();
    writeFileSync(path.join(root, 'env'), 'TIDEWIRE_TEST_A=should-not-load\n');
    const result = loadRootEnv(root);
    expect(result.loaded).toBe(false);
    expect(process.env.TIDEWIRE_TEST_A).toBeUndefined();
  });
});
