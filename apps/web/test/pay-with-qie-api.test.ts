import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GET as payWithQie } from '@/app/api/v1/public/swap/pay-with-qie/route';
import { call, closeHarness, createHarness, freshIp } from './harness';
import type { Harness } from './harness';

let h: Harness;
beforeAll(() => {
  h = createHarness();
});
afterAll(async () => {
  await closeHarness(h);
});

const WALLET = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';
const url = (q: string) => `/api/v1/public/swap/pay-with-qie?${q}`;

describe('GET /api/v1/public/swap/pay-with-qie', () => {
  it('is public (no sign-in) and says "not_configured" where no QIEDEX router is set up', async () => {
    const res = await call(payWithQie, url(`amountOut=5000000&from=${WALLET}`));
    expect(res.status).toBe(200);
    expect(res.json).toMatchObject({ available: false, reason: 'not_configured' });
  });

  it('refuses a missing, non-numeric, negative, fractional or oversized amount, and a bad wallet, with 422', async () => {
    for (const q of [
      `from=${WALLET}`,
      `amountOut=abc&from=${WALLET}`,
      `amountOut=-5&from=${WALLET}`,
      `amountOut=5.5&from=${WALLET}`,
      `amountOut=${'9'.repeat(30)}&from=${WALLET}`,
      'amountOut=5000000',
      'amountOut=5000000&from=0x123',
      'amountOut=5000000&from=not-an-address',
    ]) {
      const res = await call(payWithQie, url(q));
      expect(res.status, q).toBe(422);
    }
  });

  it('hands the amount (as a bigint) and the payer to the planner, and returns its answer unchanged', async () => {
    const seen: { amountOutUnits: bigint; payer: string }[] = [];
    h.deps.payWithQie = async (input) => {
      seen.push(input);
      return {
        available: false,
        reason: 'price_impact',
        message: 'Pay with QIE works for amounts up to about $23 right now. Pay in QUSDC.',
      };
    };
    const res = await call(payWithQie, url(`amountOut=40000000&from=${WALLET}`));
    expect(res.status).toBe(200);
    expect(res.json).toEqual({
      available: false,
      reason: 'price_impact',
      message: 'Pay with QIE works for amounts up to about $23 right now. Pay in QUSDC.',
    });
    expect(seen).toHaveLength(1);
    expect(seen[0]?.amountOutUnits).toBe(40_000_000n);
    expect(seen[0]?.payer.toLowerCase()).toBe(WALLET.toLowerCase());
  });

  it('never lets the caller choose the token, the router or the recipient: extra parameters are ignored', async () => {
    const seen: Record<string, unknown>[] = [];
    h.deps.payWithQie = async (input) => {
      seen.push(input as unknown as Record<string, unknown>);
      return { available: false, reason: 'not_configured', message: 'x' };
    };
    await call(
      payWithQie,
      url(
        `amountOut=5000000&from=${WALLET}&tokenOut=0x0000000000000000000000000000000000000001&router=0x0000000000000000000000000000000000000002&recipient=0x0000000000000000000000000000000000000003`,
      ),
    );
    expect(Object.keys(seen[0] ?? {}).sort()).toEqual(['amountOutUnits', 'payer']);
  });

  it('is rate limited per IP: the 21st request in a minute is refused', async () => {
    const ip = freshIp();
    for (let i = 0; i < 20; i++) {
      expect((await call(payWithQie, url(`amountOut=5000000&from=${WALLET}`), { ip })).status).toBe(
        200,
      );
    }
    const limited = await call(payWithQie, url(`amountOut=5000000&from=${WALLET}`), { ip });
    expect(limited.status).toBe(429);
    // another visitor is not affected
    expect((await call(payWithQie, url(`amountOut=5000000&from=${WALLET}`))).status).toBe(200);
  });
});
