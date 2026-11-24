import { readFileSync } from 'node:fs';
import path from 'node:path';
import { loadFixture } from '@nomicfoundation/hardhat-network-helpers';
import { expect } from 'chai';
import ts from 'typescript';
import { deployFixture, seededRandom } from './helpers';

/**
 * The TypeScript fee maths the app really uses: packages/core/src/money/money.ts, loaded from SOURCE (no copy,
 * no fixture). packages/core is an ES module package while Hardhat loads tests as CommonJS, so the file is
 * transpiled here and evaluated. It has no imports, which is what makes that safe (core's own money tests
 * enforce it stays dependency-free).
 */
function loadCoreMoney(): { mulBps: (units: bigint, bps: number) => bigint } {
  const file = path.resolve(__dirname, '../../core/src/money/money.ts');
  const source = readFileSync(file, 'utf8');
  if (/^\s*import\s/m.test(source)) {
    throw new Error(
      'packages/core/src/money/money.ts must stay dependency-free (the parity test loads it standalone)',
    );
  }
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const moduleShim: { exports: Record<string, unknown> } = { exports: {} };
  new Function('module', 'exports', outputText)(moduleShim, moduleShim.exports);
  const { mulBps } = moduleShim.exports as { mulBps?: (units: bigint, bps: number) => bigint };
  if (typeof mulBps !== 'function')
    throw new Error('mulBps was not exported by packages/core/src/money/money.ts');
  return { mulBps };
}

const { mulBps } = loadCoreMoney();

/**
 * Parity between the off-chain money maths and the deployed router (PAYMENT_ENGINE.md §9). The app quotes a
 * fee with mulBps() before the payer signs; the router charges _fee(); a single unit of disagreement would
 * make every payment a mismatch. So they are compared on the real compiled contract, in-process.
 */

const SEED = 20_261_125;
const AMOUNTS = 1_000;

/** A random amount spread across magnitudes (1 unit … ~2^128), so small, large and boundary values all occur. */
function randomAmount(rand: () => number): bigint {
  const bits = 1 + Math.floor(rand() * 128);
  let value = 0n;
  for (let i = 0; i < bits; i += 16) value = (value << 16n) | BigInt(Math.floor(rand() * 65_536));
  value &= (1n << BigInt(bits)) - 1n;
  return value === 0n ? 1n : value;
}

/** Amounts that sit on rounding boundaries for 50 bps and for every bps in 0…100. */
const EDGES: bigint[] = [
  0n,
  1n,
  2n,
  99n,
  100n,
  101n,
  199n,
  200n,
  201n,
  9_999n,
  10_000n,
  10_001n,
  19_999n,
  20_000n,
  20_001n,
  999_999n,
  1_000_000n,
  1_000_001n,
  1_250_500_000n,
  10n ** 12n,
  10n ** 15n - 1n,
  2n ** 128n - 1n,
];

describe(`money parity: TypeScript mulBps() == TidewireRouter fee maths (seed ${SEED})`, () => {
  it(`quoteCollection at the production 50 bps matches mulBps on ${AMOUNTS} random amounts`, async () => {
    const { router } = await loadFixture(deployFixture);
    expect(await router.read.collectionFeeBps()).to.equal(50);
    const rand = seededRandom(SEED);
    for (let i = 0; i < AMOUNTS; i++) {
      const amount = randomAmount(rand);
      const [fee, merchantReceives] = await router.read.quoteCollection([amount]);
      expect(fee, `fee for ${amount} (#${i})`).to.equal(mulBps(amount, 50));
      expect(merchantReceives, `net for ${amount} (#${i})`).to.equal(amount - mulBps(amount, 50));
    }
  });

  it('quotePayout matches mulBps, and the payer pays amount + fee, on random amounts at a non-zero payout fee', async () => {
    const { router } = await loadFixture(deployFixture);
    await router.write.setFees([50, 25]);
    const rand = seededRandom(SEED + 1);
    for (let i = 0; i < AMOUNTS; i++) {
      const amount = randomAmount(rand);
      const [fee, senderPays] = await router.read.quotePayout([amount]);
      expect(fee, `payout fee for ${amount} (#${i})`).to.equal(mulBps(amount, 25));
      expect(senderPays, `payout total for ${amount} (#${i})`).to.equal(
        amount + mulBps(amount, 25),
      );
    }
  });

  it('agrees on the rounding edges for every allowed fee, 0 … 100 bps', async () => {
    const { router } = await loadFixture(deployFixture);
    const rand = seededRandom(SEED + 2);
    for (let bps = 0; bps <= 100; bps++) {
      await router.write.setFees([bps, bps]);
      const amounts = [...EDGES, randomAmount(rand), randomAmount(rand)];
      for (const amount of amounts) {
        const [cFee] = await router.read.quoteCollection([amount]);
        const [pFee] = await router.read.quotePayout([amount]);
        expect(cFee, `collection ${amount} @ ${bps} bps`).to.equal(mulBps(amount, bps));
        expect(pFee, `payout ${amount} @ ${bps} bps`).to.equal(mulBps(amount, bps));
      }
    }
  });

  it("fees round DOWN (in the payer's favour): 199 units at 50 bps is a fee of 0, and 200 units is exactly 1", async () => {
    const { router } = await loadFixture(deployFixture);
    expect((await router.read.quoteCollection([1n]))[0]).to.equal(0n);
    expect((await router.read.quoteCollection([199n]))[0]).to.equal(0n);
    expect((await router.read.quoteCollection([200n]))[0]).to.equal(1n);
    expect(mulBps(1n, 50)).to.equal(0n);
    expect(mulBps(199n, 50)).to.equal(0n);
    expect(mulBps(200n, 50)).to.equal(1n);
  });
});
