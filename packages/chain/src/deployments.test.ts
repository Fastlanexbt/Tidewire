import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { addresses, findDeployment, getDeployment } from './index';

const DEPLOYMENTS_DIR = path.resolve(import.meta.dirname, '../../contracts/deployments');

describe('getDeployment', () => {
  it('throws a helpful error for a chain with no deployment', () => {
    // 1983 is a chain Tidewire never deploys to (QIE Mainnet 1990 has had a deployment since 26 Nov 2026).
    expect(() => getDeployment(1983)).toThrow(
      /No TidewireRouter deployment is recorded for chain 1983/,
    );
    expect(() => getDeployment(1983)).toThrow(/BLOCKCHAIN_ARCHITECTURE/);
  });

  it('QIE Mainnet resolves to the deployed router and the canonical QUSDC (docs/QIE_ECOSYSTEM.md §3)', () => {
    const mainnet = getDeployment(1990);
    expect(mainnet.router).toMatch(/^0x[0-9a-fA-F]{40}$/);
    expect(mainnet.token.address).toBe('0x3F43DA82eC9A4f5285F10FaF1F26EcA7319E5DA5');
    expect(mainnet.token.symbol).toBe('QUSDC');
    expect(mainnet.token.decimals).toBe(6);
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
