import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * CLAUDE.md rule 4 (amended 29 Nov 2026): a payment reaches SETTLED_ON_CHAIN / COMPLETED only from the router's own events,
 * applied through `applyChainEvent` / `applyBlockEvents` and the state machine. Exactly two callers may do that:
 *   - the indexer          (sync/indexer.ts: the worker and `syncOnce`)
 *   - the fast confirmation (sync/confirm.ts: re-reads the receipt and router logs itself, waits for CONFIRMATIONS)
 * This is a static guard over every product file in the repo (core, chain, apps/web, apps/worker): no other code path can
 * mark a payment completed. The state machine also refuses the `chainSettled` trigger from any actor but `indexer`.
 */

const REPO = join(__dirname, '..', '..', '..', '..');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (
      [
        'node_modules',
        'dist',
        '.next',
        'artifacts',
        'cache',
        'typechain-types',
        'generated',
      ].includes(name)
    )
      return [];
    return statSync(full).isDirectory()
      ? files(full)
      : /\.(ts|tsx|mts|cts|js|mjs|cjs)$/.test(name)
        ? [full]
        : [];
  });
}

const isTest = (file: string) =>
  /\.test\.(ts|tsx)$/.test(file) ||
  file.split(sep).includes('test') ||
  file.endsWith(`${sep}testing.ts`);
const rel = (file: string) => relative(REPO, file).split(sep).join('/');

/** Comments are not code: a sentence that names `applyBlockEvents` is not a call. */
const stripComments = (source: string) =>
  source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

const PRODUCT = ['apps', 'packages']
  .flatMap((top) => files(join(REPO, top)))
  .filter((f) => !isTest(f) && !rel(f).startsWith('packages/contracts/'))
  .map((file) => ({ path: rel(file), code: stripComments(readFileSync(file, 'utf8')) }));

const filesMatching = (pattern: RegExp) =>
  PRODUCT.filter((f) => pattern.test(f.code))
    .map((f) => f.path)
    .sort();

describe('only the indexer and the fast confirmation can complete a payment from the chain', () => {
  it('scans a non-trivial number of files (the guard itself is alive)', () => {
    expect(PRODUCT.length).toBeGreaterThan(200);
    expect(PRODUCT.some((f) => f.path === 'packages/core/src/sync/indexer.ts')).toBe(true);
    expect(PRODUCT.some((f) => f.path.startsWith('apps/web/'))).toBe(true);
  });

  it('applyChainEvent and applyBlockEvents are used only by the engine, the indexer and the fast confirmation', () => {
    expect(filesMatching(/\b(applyChainEvent|applyBlockEvents)\b/)).toEqual([
      'packages/core/src/payments/apply-block.ts',
      'packages/core/src/payments/apply-event.ts',
      'packages/core/src/sync/confirm.ts',
      'packages/core/src/sync/indexer.ts',
    ]);
  });

  it('the chainSettled trigger is fired only by applyChainEvent (and the dev seed, which the engine restricts to the indexer actor)', () => {
    const offenders = filesMatching(/['"]chainSettled['"]/).filter(
      (p) =>
        ![
          'packages/core/src/payments/apply-event.ts',
          'packages/core/src/payments/state-machine.ts',
          'packages/core/src/payments/transitions.ts',
          'packages/core/src/payments/types.ts',
          'packages/core/src/payments/effects.ts',
          // A pure decision function: it returns the name of the trigger, it fires nothing.
          'packages/core/src/payments/matching.ts',
          'packages/core/src/system/seed/seed.ts',
        ].includes(p),
    );
    expect(offenders).toEqual([]);
  });

  it('the indexer actor is created only by the engine (and the dev seed); context.ts only declares its type', () => {
    expect(filesMatching(/kind:\s*['"]indexer['"]/)).toEqual([
      'packages/core/src/context.ts',
      'packages/core/src/payments/apply-block.ts',
      'packages/core/src/payments/apply-event.ts',
      'packages/core/src/system/seed/seed.ts',
    ]);
  });

  it("the fast confirmation is reached only from its own module and the web app's sync wrapper (routes go through deps)", () => {
    expect(
      filesMatching(/\b(confirmTxFromChain|confirmPaymentFromChain|confirmBatchFromChain)\b/),
    ).toEqual(['apps/web/lib/sync/index.ts', 'packages/core/src/sync/confirm.ts']);
  });

  it('no route handler or component imports the engine entry points', () => {
    const web = PRODUCT.filter(
      (f) => f.path.startsWith('apps/web/') && /from ['"]@tidewire\/core/.test(f.code),
    );
    const offenders = web
      .filter((f) => /\b(applyChainEvent|applyBlockEvents)\b|\btransition\s*\(/.test(f.code))
      .map((f) => f.path);
    expect(offenders).toEqual([]);
  });

  it('the patterns do catch the forms they are meant to catch', () => {
    expect(stripComments('// applyBlockEvents(x)\nconst a = 1;')).not.toContain('applyBlockEvents');
    expect(stripComments('/* applyChainEvent */ run()')).not.toContain('applyChainEvent');
    expect(stripComments("fetch('https://example.org')")).toContain('https://example.org');
    expect(/\b(applyChainEvent|applyBlockEvents)\b/.test('await applyBlockEvents(ctx, e)')).toBe(
      true,
    );
    expect(/['"]chainSettled['"]/.test("transition(ctx, id, 'chainSettled', {})")).toBe(true);
  });
});
