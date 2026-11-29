import { afterAll, describe, expect, it } from 'vitest';
import { GET as swapPlan } from '@/app/api/v1/swap/plan/route';
import { registerAndSignIn } from './actors';
import { call, closeHarness, createHarness } from './harness';

/** GET /api/v1/swap/plan: signed-in only, validated, and the same for an Individual and a Business. */

const WALLET = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';
const seen: unknown[] = [];
const h = createHarness({
  swapPlan: async (input) => {
    seen.push(input);
    return {
      available: false,
      reason: 'price_impact',
      message: 'too big',
      maxUsdFor3PctImpact: 130,
    };
  },
});
afterAll(async () => {
  await closeHarness(h);
});

const url = (q: Record<string, string>) => `/api/v1/swap/plan?${new URLSearchParams(q)}`;
const good = { from: 'QIE', to: 'QUSDC', amountIn: '1000000000000000000', wallet: WALLET };

describe('GET /api/v1/swap/plan', () => {
  it('needs a session (401 with the short error shape)', async () => {
    const r = await call(swapPlan, url(good));
    expect(r.status).toBe(401);
    expect(r.json.error).toMatchObject({ code: 'unauthenticated' });
  });

  it('answers an Individual and a Business alike, passing the typed values (not a token or router) to the planner', async () => {
    for (const kind of ['INDIVIDUAL', 'BUSINESS'] as const) {
      const person = await registerAndSignIn(h, kind);
      seen.length = 0;
      const r = await call(
        swapPlan,
        url({ ...good, from: 'QUSDC', to: 'QIE', amountIn: '2500000', slippageBps: '100' }),
        {
          cookie: person.cookie,
        },
      );
      expect(r.status, kind).toBe(200);
      expect(r.json).toMatchObject({ available: false, reason: 'price_impact' });
      expect(seen).toEqual([
        { from: 'QUSDC', to: 'QIE', amountInUnits: 2_500_000n, wallet: WALLET, slippageBps: 100 },
      ]);
    }
  });

  it('refuses bad input before the planner is asked: a bad wallet, a non-number, a decimal amount, an odd asset id', async () => {
    const person = await registerAndSignIn(h, 'INDIVIDUAL');
    seen.length = 0;
    for (const bad of [
      { ...good, wallet: '0x123' },
      { ...good, amountIn: 'abc' },
      { ...good, amountIn: '1.5' },
      { ...good, from: 'qie; drop' },
      { ...good, slippageBps: '-5' },
    ]) {
      const r = await call(swapPlan, url(bad), { cookie: person.cookie });
      expect(r.status, JSON.stringify(bad)).toBe(422);
      expect(r.json.error).toMatchObject({ code: 'validation_failed' });
    }
    expect(seen).toHaveLength(0);
  });
});
