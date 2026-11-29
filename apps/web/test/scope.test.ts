import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Standing guards for two founder decisions (HACKATHON_SCOPE.md):
 *  1. no screen may promise a CUSTODIAL or server-made wallet. (29 Nov 2026: a wallet created in the person's own browser is now
 *     offered, with its key kept only on their device; that is not a built-in wallet, and local-wallet.test.ts guards that no key can
 *     leave the device. The words below stay banned because they would describe a wallet Tidewire makes or holds.)
 *  2. the production domain is undecided, so product code never hard-codes it: everything derives from APP_URL.
 */

const repo = path.resolve(import.meta.dirname, '..', '..', '..');

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (
      ['node_modules', '.next', '.turbo', 'dist', 'coverage', 'artifacts', 'cache'].includes(name)
    )
      return [];
    if (statSync(full).isDirectory()) return walk(full);
    return /\.(ts|tsx|mjs|css)$/.test(name) ? [full] : [];
  });
}

const isTest = (f: string) => /\.test\.(ts|tsx)$/.test(f) || f.split(path.sep).includes('test');
const rel = (f: string) => path.relative(repo, f).split(path.sep).join('/');

/** Source with comments removed, so a comment may EXPLAIN why something is absent. */
function withoutComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

describe('no screen promises a custodial or built-in wallet', () => {
  const ui = ['app', 'components']
    .flatMap((d) => walk(path.join(repo, 'apps', 'web', d)))
    .filter((f) => !isTest(f));

  it('scans a real number of UI files', () => {
    expect(ui.length).toBeGreaterThan(25);
  });

  it('has no "built-in wallet", "embedded wallet", "wallet is ready" or "created for you automatically" wording in UI text', () => {
    const banned = /built-in wallet|embedded wallet|wallet is ready|created for you automatically/i;
    const offenders = ui
      .filter((f) => banned.test(withoutComments(readFileSync(f, 'utf8'))))
      .map(rel);
    expect(offenders).toEqual([]);
  });

  it('the onboarding wallet step offers QIE Wallet / MetaMask and a "Get QIE Wallet" link when none is installed', () => {
    const onboarding = readFileSync(
      path.join(repo, 'apps/web/components/onboarding-wallets.tsx'),
      'utf8',
    );
    expect(onboarding).toMatch(/Connect your wallet/);
    expect(onboarding).toMatch(/QIE Wallet \(or MetaMask\)/);
    // The words live in the presentational view (the button wires wagmi to it).
    const button = readFileSync(
      path.join(repo, 'apps/web/components/wallet/wallet-connect-view.tsx'),
      'utf8',
    );
    expect(button).toMatch(/Get QIE Wallet/);
    expect(button).toContain('QIE_WALLET_URL');
  });
});

describe('no hard-coded product domain in product source (everything derives from APP_URL)', () => {
  const dirs = [
    'apps/web/app',
    'apps/web/components',
    'apps/web/lib',
    'apps/web/middleware.ts',
    ...['core', 'email', 'chain', 'db', 'config'].map((p) => `packages/${p}/src`),
  ];
  const files = dirs
    .flatMap((d) => {
      const full = path.join(repo, d);
      return statSync(full).isDirectory() ? walk(full) : [full];
    })
    .filter((f) => !isTest(f) && !/\.test\./.test(f));

  it('scans a real number of files', () => {
    expect(files.length).toBeGreaterThan(100);
  });

  it('contains no tidewire.* domain (the real one is undecided), in code or in comments', () => {
    const domain = /\btidewire\.(app|io|com|xyz|net|org|finance|co)\b/i;
    const offenders = files.filter((f) => domain.test(readFileSync(f, 'utf8'))).map(rel);
    expect(offenders).toEqual([]);
  });
});
