import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { parseEnv } from 'node:util';

/** Walks up from `from` until it finds pnpm-workspace.yaml (the repo root). */
export function findRepoRoot(from: string = process.cwd()): string | null {
  let dir = path.resolve(from);
  for (;;) {
    if (existsSync(path.join(dir, 'pnpm-workspace.yaml'))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

export interface LoadRootEnvResult {
  loaded: boolean;
  /** Path of the file that was read, or the path that was looked for when `loaded` is false. */
  file: string | null;
}

/**
 * Loads the repo-root `.env` into `process.env` for the worker and for scripts.
 * Variables that are already set in the real environment always win. Contents are never logged.
 */
export function loadRootEnv(from: string = process.cwd()): LoadRootEnvResult {
  const root = findRepoRoot(from);
  if (!root) return { loaded: false, file: null };
  const file = path.join(root, '.env');
  if (!existsSync(file)) return { loaded: false, file };
  const parsed = parseEnv(readFileSync(file, 'utf8'));
  for (const [key, value] of Object.entries(parsed)) {
    if (process.env[key] === undefined) process.env[key] = value;
  }
  return { loaded: true, file };
}
