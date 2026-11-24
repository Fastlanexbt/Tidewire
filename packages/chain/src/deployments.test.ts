import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { addresses, findDeployment, getDeployment } from './index';

const DEPLOYMENTS_DIR = path.resolve(import.meta.dirname, '../../contracts/deployments');

describe('getDeployment', () => {
  it('throws a helpful error for a chain with no deployment', () => {
    expect(() => getDeployment(1990)).toThrow(
      /No TidewireRouter deployment is recorded for chain 1990/,
    );
    expect(() => getDeployment(1990)).toThrow(/BLOCKCHAIN_ARCHITECTURE/);
  });

  it('points local developers at the right commands', () => {
    if (findDeployment(31337)) return; // a local deployment is recorded on this machine
    expect(() => getDeployment(31337)).toThrow(/chain:node/);
  });

  it('never invents a deployment', () => {
    expect(findDeployment(1983)).toBeUndefined();
    expect(findDeployment(999)).toBeUndefined();
  });
});

describe('addresses.ts stays in sync with the recorded deployments', () => {
  const files = fs.existsSync(DEPLOYMENTS_DIR)
    ? fs.readdirSync(DEPLOYMENTS_DIR).filter((f) => /^\d+\.json$/.test(f))
    : [];

  it.each(files)('%s matches its addresses.ts entry', (file) => {
    const record = JSON.parse(fs.readFileSync(path.join(DEPLOYMENTS_DIR, file), 'utf8')) as {
      chainId: number;
      router: string;
      deployBlock: number;
      token: { symbol: string; address: string; decimals: number };
    };
    const entry = (
      addresses as Record<
        number,
        {
          router: string;
          deployBlock: number;
          token: { symbol: string; address: string; decimals: number };
        }
      >
    )[record.chainId];
    expect(
      entry,
      `addresses.ts has no entry for chain ${record.chainId}: re-run the deploy`,
    ).toBeDefined();
    expect(entry?.router).toBe(record.router);
    expect(entry?.token).toEqual({
      symbol: record.token.symbol,
      address: record.token.address,
      decimals: record.token.decimals,
    });
    // The local chain is always scanned from genesis; other chains use the real deploy block.
    expect(entry?.deployBlock).toBe(record.chainId === 31337 ? 0 : record.deployBlock);
  });

  it('only contains checksummed-looking addresses', () => {
    for (const entry of Object.values(addresses) as {
      router: string;
      token: { address: string };
    }[]) {
      expect(entry.router).toMatch(/^0x[0-9a-fA-F]{40}$/);
      expect(entry.token.address).toMatch(/^0x[0-9a-fA-F]{40}$/);
    }
  });
});
