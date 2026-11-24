import path from 'node:path';
import { ESLint } from 'eslint';
import { beforeAll, describe, expect, it } from 'vitest';
import { findRepoRoot } from './index';

/**
 * Tests the repo's ESLint rules by linting snippets as if they lived at a given path.
 * This proves the import boundaries and money bans actually fire, and only where intended.
 */
function requireRepoRoot(): string {
  const found = findRepoRoot(import.meta.dirname);
  if (!found) throw new Error('repo root not found');
  return found;
}
const root = requireRepoRoot();

let eslint: ESLint;
beforeAll(() => {
  eslint = new ESLint({ cwd: root, overrideConfigFile: path.join(root, 'eslint.config.mjs') });
});

async function ruleIds(code: string, relativePath: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath: path.join(root, relativePath) });
  return (result?.messages ?? []).map((m) => m.ruleId ?? 'parse-error');
}

const MONEY_FILE = 'packages/core/src/money/example.ts';

describe('money bans (packages/core/src/{money,payments,ledger,invoices})', () => {
  it.each([
    ['parseFloat', 'export const a = parseFloat("1.5");'],
    ['Number()', 'export const a = Number("1");'],
    ['new Number()', 'export const a = new Number(1);'],
    ['Number.parseFloat', 'export const a = Number.parseFloat("1.5");'],
    ['Math.floor', 'export const a = Math.floor(1.5);'],
    ['toFixed', 'export const a = (1.5).toFixed(2);'],
  ])('flags %s', async (_name, code) => {
    expect((await ruleIds(code, MONEY_FILE)).length).toBeGreaterThan(0);
  });

  it.each(['payments', 'ledger', 'invoices'])(
    'applies to packages/core/src/%s too',
    async (dir) => {
      const ids = await ruleIds(
        'export const a = parseFloat("1");',
        `packages/core/src/${dir}/example.ts`,
      );
      expect(ids.length).toBeGreaterThan(0);
    },
  );

  it('allows bigint math in those folders', async () => {
    expect(await ruleIds('export const fee = (10n * 50n) / 10_000n;', MONEY_FILE)).toEqual([]);
  });

  it('does not apply outside the money folders', async () => {
    expect(
      await ruleIds('export const a = Math.floor(1.5);', 'packages/core/src/other/example.ts'),
    ).toEqual([]);
  });
});

describe('packages/core import boundaries', () => {
  it.each([
    ['react', "import { useState } from 'react'; export const a = useState;"],
    ['next/server', "import { NextResponse } from 'next/server'; export const a = NextResponse;"],
    ['react-dom', "import { render } from 'react-dom'; export const a = render;"],
    ['@tidewire/web', "import { x } from '@tidewire/web'; export const a = x;"],
    [
      'a relative path into apps/',
      "import { x } from '../../../../apps/web/lib/env'; export const a = x;",
    ],
  ])('forbids importing %s', async (_name, code) => {
    expect(await ruleIds(code, 'packages/core/src/example.ts')).toContain('no-restricted-imports');
  });

  it('allows core to import db and chain packages', async () => {
    const code = "import { PACKAGE_NAME } from '@tidewire/db'; export const a = PACKAGE_NAME;";
    expect(await ruleIds(code, 'packages/core/src/example.ts')).not.toContain(
      'no-restricted-imports',
    );
  });

  it('does not restrict react in the web app', async () => {
    const code = "import { useState } from 'react'; export const a = useState;";
    expect(await ruleIds(code, 'apps/web/lib/example.ts')).not.toContain('no-restricted-imports');
  });
});

describe("the raw Prisma client ('@tidewire/db/system')", () => {
  const code = "import { getPrisma } from '@tidewire/db/system'; export const a = getPrisma;";

  it.each([
    'packages/core/src/payments/example.ts',
    'packages/core/src/example.ts',
    'apps/web/lib/example.ts',
  ])('is forbidden in %s', async (file) => {
    expect(await ruleIds(code, file)).toContain('no-restricted-imports');
  });

  it('is allowed in core system/ entry points (seed, jobs), in tests and in the test helpers', async () => {
    for (const file of [
      'packages/core/src/system/seed/run.ts',
      'packages/core/src/payments/example.test.ts',
      'packages/core/src/testing.ts',
    ]) {
      expect(await ruleIds(code, file), file).not.toContain('no-restricted-imports');
    }
  });

  it('is allowed in the db package itself and in the worker', async () => {
    for (const file of ['packages/db/src/example.ts', 'apps/worker/src/example.ts']) {
      expect(await ruleIds(code, file), file).not.toContain('no-restricted-imports');
    }
  });

  it('keeps the react/next boundary for core files that also get this rule', async () => {
    const react = "import { useState } from 'react'; export const a = useState;";
    expect(await ruleIds(react, 'packages/core/src/payments/example.ts')).toContain(
      'no-restricted-imports',
    );
    expect(await ruleIds(react, 'packages/core/src/system/example.ts')).toContain(
      'no-restricted-imports',
    );
  });

  it('does not restrict react in the web app (only the raw client)', async () => {
    const react = "import { useState } from 'react'; export const a = useState;";
    expect(await ruleIds(react, 'apps/web/lib/example.ts')).not.toContain('no-restricted-imports');
  });
});

describe('general rules', () => {
  it('forbids any and @ts-ignore', async () => {
    expect(await ruleIds('export const a: any = 1;', 'packages/core/src/example.ts')).toContain(
      '@typescript-eslint/no-explicit-any',
    );
    expect(
      await ruleIds('// @ts-ignore\nexport const a: number = "x";', 'packages/core/src/example.ts'),
    ).toContain('@typescript-eslint/ban-ts-comment');
  });
});
