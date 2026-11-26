import { spawn, spawnSync } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import type { TestProject } from 'vitest/node';
import migrateTestDatabase from '../../../../packages/db/test/global-setup';

/**
 * Starts what the end-to-end suite needs, once: the TEST database (migrated and safety-checked exactly like the other
 * suites) and a Hardhat node on its own port, mining every ~1 s as well as on every transaction, so CONFIRMATIONS=3
 * behaves as it does in production. The contracts are compiled first if their artifacts are missing.
 */

const PORT = 8546;
const RPC_URL = `http://127.0.0.1:${PORT}`;
const CONTRACTS = path.resolve(import.meta.dirname, '../../../../packages/contracts');

declare module 'vitest' {
  export interface ProvidedContext {
    rpcUrl: string;
  }
}

let node: ChildProcess | null = null;

async function ready(timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(RPC_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_chainId', params: [] }),
      });
      if (res.ok) return;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`The Hardhat node did not start on ${RPC_URL} within ${timeoutMs / 1000}s`);
}

export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  migrateTestDatabase();

  const artifact = path.join(
    CONTRACTS,
    'artifacts/contracts/TidewireRouter.sol/TidewireRouter.json',
  );
  if (!existsSync(artifact)) {
    const compiled = spawnSync('pnpm exec hardhat compile', {
      shell: true,
      cwd: CONTRACTS,
      encoding: 'utf8',
    });
    if (compiled.status !== 0)
      throw new Error(`hardhat compile failed:\n${compiled.stdout}\n${compiled.stderr}`);
  }

  node = spawn(`pnpm exec hardhat node --port ${PORT}`, {
    shell: true,
    cwd: CONTRACTS,
    stdio: 'ignore',
    env: { ...process.env, TIDEWIRE_MINING_INTERVAL_MS: '1000' },
  });
  await ready(90_000);
  project.provide('rpcUrl', RPC_URL);

  return async () => {
    if (!node?.pid) return;
    // `shell: true` starts a shell that starts node: stop the whole tree.
    if (process.platform === 'win32') spawnSync(`taskkill /pid ${node.pid} /T /F`, { shell: true });
    else node.kill('SIGTERM');
    node = null;
  };
}
