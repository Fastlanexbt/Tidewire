import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * CLAUDE.md rule 6: payment status changes only through transition(). This is a static guard: it scans the
 * product source for any Payment write outside the two files that are allowed to make them.
 *   - UPDATE (status or anything else):  only payments/state-machine.ts
 *   - CREATE:                            only payments/state-machine-writes.ts
 */

const SRC = join(__dirname, '..');
const ROOT = join(SRC, '..', '..'); // packages/

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (name === 'node_modules' || name === 'dist' || name === '.next') return [];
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
const rel = (file: string) => relative(ROOT, file).split(sep).join('/');

// Every package's product code, not just core (apps are scanned too once they exist).
const PRODUCT = ['core', 'db', 'contracts', 'config']
  .flatMap((pkg) => {
    try {
      return files(join(ROOT, pkg));
    } catch {
      return [];
    }
  })
  .filter(
    (f) =>
      !isTest(f) &&
      !f.includes(`${sep}artifacts${sep}`) &&
      !f.includes(`${sep}cache${sep}`) &&
      !f.includes(`${sep}typechain`) &&
      !f.includes(`${sep}generated${sep}`),
  );

const WRITE = /\.payment\s*\.\s*(update|updateMany|upsert|delete|deleteMany)\s*\(/;
const CREATE = /\.payment\s*\.\s*(create|createMany|createManyAndReturn)\s*\(/;
const SQL = /(UPDATE|INSERT\s+INTO|DELETE\s+FROM)\s+"Payment"/i;

describe('no direct Payment writes outside the state machine', () => {
  it('scans a non-trivial number of files (the guard itself is alive)', () => {
    expect(PRODUCT.length).toBeGreaterThan(20);
    expect(PRODUCT.some((f) => rel(f) === 'core/src/payments/state-machine.ts')).toBe(true);
  });

  it('only state-machine.ts updates or deletes a Payment', () => {
    const offenders = PRODUCT.filter((f) => WRITE.test(readFileSync(f, 'utf8'))).map(rel);
    expect(offenders).toEqual(['core/src/payments/state-machine.ts']);
  });

  it('only state-machine-writes.ts creates a Payment', () => {
    const offenders = PRODUCT.filter((f) => CREATE.test(readFileSync(f, 'utf8'))).map(rel);
    expect(offenders).toEqual(['core/src/payments/state-machine-writes.ts']);
  });

  it('raw SQL writes to the Payment table only in the engine (state-machine.ts: the bulk settlement of a batch)', () => {
    const offenders = PRODUCT.filter((f) => SQL.test(readFileSync(f, 'utf8'))).map(rel);
    expect(offenders).toEqual(['core/src/payments/state-machine.ts']);
  });

  it('the patterns do catch the forms they are meant to catch', () => {
    for (const bad of [
      'tx.payment.update({',
      'db.payment\n.update(',
      'prisma.payment.updateMany(',
      'x.payment.upsert (',
    ])
      expect(WRITE.test(bad)).toBe(true);
    for (const bad of ['tx.payment.create({', 'db.payment.createMany('])
      expect(CREATE.test(bad)).toBe(true);
    for (const ok of [
      'tx.paymentEvent.create({',
      'db.paymentLink.update(',
      'tx.payment.findUnique(',
    ]) {
      expect(WRITE.test(ok) || CREATE.test(ok)).toBe(false);
    }
    expect(SQL.test('UPDATE "Payment" SET status = 1')).toBe(true);
  });
});
