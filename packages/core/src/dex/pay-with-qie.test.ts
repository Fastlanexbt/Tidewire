/* eslint-disable @typescript-eslint/no-explicit-any -- fixtures are loose JSON that each test tampers with */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { encodeFunctionData, parseAbi } from 'viem';
import { describe, expect, it } from 'vitest';
import {
  isVerifiedToken,
  MAX_PRICE_IMPACT_BPS,
  planPayWithQie,
  priceImpactBps,
  QIE_GAS_RESERVE_WEI,
} from './pay-with-qie';
import type { PayWithQieInput } from './pay-with-qie';
import { parseQuote, parseSwapBuild, QiedexError } from './qiedex';
import type { VerifiedList } from './qiedex';

/** "Pay with QIE" decisions against REAL captured QIEDEX answers, with one field tampered at a time. */

const raw = (name: string) =>
  JSON.parse(readFileSync(path.join(import.meta.dirname, 'fixtures', name), 'utf8')) as Record<
    string,
    any
  >;
const QUSDC = '0x3F43DA82eC9A4f5285F10FaF1F26EcA7319E5DA5';
const ROUTER = '0x08cd2e72e156D8563B4351eb4065C262A9f553Ef';
const PAYER = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';
const WQIE = '0x0087904D95BEe9E5F24dc8852804b547981A9139';
const verified = parseVerified(raw('tokens-verified.json'));
function parseVerified(j: Record<string, any>): VerifiedList {
  return { tokens: j.tokens };
}

const input = (over: Partial<PayWithQieInput> = {}): PayWithQieInput => ({
  amountOutUnits: 5_000_000n,
  payer: PAYER,
  chainId: 1990,
  token: { address: QUSDC },
  router: ROUTER,
  nowSeconds: 1_795_691_791, // the moment the fixtures were captured
  ...over,
});

function dex(
  opts: {
    swap?: Record<string, any>;
    quote?: Record<string, any>;
    list?: VerifiedList;
    fail?: 'quote' | 'swap' | 'list';
  } = {},
) {
  const calls: string[] = [];
  return {
    calls,
    quote: async () => {
      calls.push('quote');
      if (opts.fail === 'quote') throw new QiedexError('network', 'down');
      return parseQuote(opts.quote ?? raw('quote-exact-out-5.json'));
    },
    swap: async () => {
      calls.push('swap');
      if (opts.fail === 'swap') throw new QiedexError('http', 'refused', 409);
      return parseSwapBuild(opts.swap ?? raw('swap-exact-out-5.json'));
    },
    verifiedTokens: async () => {
      calls.push('verified');
      if (opts.fail === 'list') throw new QiedexError('network', 'down');
      return opts.list ?? verified;
    },
  };
}
const tweak = (fn: (s: Record<string, any>) => void) => {
  const s = raw('swap-exact-out-5.json');
  fn(s);
  return s;
};
const routerAbi = parseAbi([
  'function swapETHForExactTokens(uint256 amountOut, address[] path, address to, uint256 deadline) payable returns (uint256[] amounts)',
]);
const data = (amountOut: bigint, to: string, tokenOut = QUSDC, deadline = 1_795_692_991n) =>
  encodeFunctionData({
    abi: routerAbi,
    functionName: 'swapETHForExactTokens',
    args: [amountOut, [WQIE, tokenOut] as `0x${string}`[], to as `0x${string}`, deadline],
  });

describe('planPayWithQie: the offer', () => {
  it('real QIEDEX data for 5 QUSDC: available, exactly the shortfall, the swap ready to sign, impact 0.11%', async () => {
    const plan = await planPayWithQie(dex(), input());
    expect(plan).toMatchObject({
      available: true,
      amountOutUnits: '5000000',
      amountInWei: '31679576340117105358',
      maxAmountInWei: '31996372103518276412',
      priceImpactBps: 11,
      tx: {
        to: '0x08cd2e72e156d8563b4351eb4065c262a9f553ef',
        chainId: 1990,
        valueWei: BigInt('0x1bc09f2e7736ccb3c').toString(),
      },
    });
    expect(plan.available && plan.maxUsdFor3PctImpact).toBeGreaterThan(100);
    // the value sent is the maximum (the router refunds what it does not spend) and never above it
    expect(plan.available && BigInt(plan.tx.valueWei) <= BigInt(plan.maxAmountInWei)).toBe(true);
  });

  it('asks for the verified list first and builds no transaction for a swap that is too big', async () => {
    const d = dex({ quote: raw('quote-exact-out-300.json') });
    const plan = await planPayWithQie(d, input({ amountOutUnits: 300_000_000n }));
    expect(d.calls).toEqual(['verified', 'quote']);
    expect(plan).toMatchObject({ available: false, reason: 'price_impact' });
  });
});

describe('the price-impact guard (3%)', () => {
  it('300 QUSDC is 6.59% on the real pool: blocked, with the live limit in the message', async () => {
    const plan = await planPayWithQie(
      dex({ quote: raw('quote-exact-out-300.json') }),
      input({ amountOutUnits: 300_000_000n }),
    );
    expect(plan.available).toBe(false);
    if (plan.available) return;
    expect(plan.message).toMatch(
      /Pay with QIE works for amounts up to about \$141 right now because QIE liquidity is limited\. Pay in QUSDC for amounts this size\./,
    );
    expect(plan.maxUsdFor3PctImpact).toBeGreaterThan(100);
  });

  it('exactly 3.00% is allowed, 3.01% is not (percent → basis points, rounded)', async () => {
    const at = (pct: number) => ({ ...raw('quote-exact-out-5.json'), priceImpactPct: pct });
    const okSwap = tweak((s) => {
      s.priceImpactPct = 3.0;
    });
    expect((await planPayWithQie(dex({ quote: at(3.0), swap: okSwap }), input())).available).toBe(
      true,
    );
    const over = tweak((s) => {
      s.priceImpactPct = 3.01;
    });
    expect(await planPayWithQie(dex({ quote: at(3.01), swap: over }), input())).toMatchObject({
      available: false,
      reason: 'price_impact',
    });
    expect(MAX_PRICE_IMPACT_BPS).toBe(300);
    expect(priceImpactBps(3.004)).toBe(300);
    expect(priceImpactBps(Number.NaN)).toBe(Number.POSITIVE_INFINITY);
    expect(priceImpactBps(-1)).toBe(Number.POSITIVE_INFINITY);
  });

  it('the swap’s own impact is re-checked even if the quote said fine', async () => {
    const swap = tweak((s) => {
      s.priceImpactPct = 8;
    });
    expect(await planPayWithQie(dex({ swap }), input())).toMatchObject({
      available: false,
      reason: 'price_impact',
    });
  });

  it('without size guidance the message still says what to do, with no invented number', async () => {
    const quote = { ...raw('quote-exact-out-300.json'), sizeGuidance: null };
    const plan = await planPayWithQie(dex({ quote }), input({ amountOutUnits: 300_000_000n }));
    expect(plan).toMatchObject({ available: false, reason: 'price_impact' });
    expect(plan.available === false && plan.message).toBe(
      'Pay with QIE works only for small amounts right now because QIE liquidity is limited. Pay in QUSDC for amounts this size.',
    );
  });
});

describe('the verified-token guard', () => {
  it('QUSDC on the verified list passes; the address is compared in any letter case', () => {
    expect(isVerifiedToken(verified, QUSDC, 1990)).toBe(true);
    expect(isVerifiedToken(verified, QUSDC.toLowerCase(), 1990)).toBe(true);
    expect(isVerifiedToken(verified, QUSDC, 1)).toBe(false); // another chain
  });

  it('an impostor that also calls itself QUSDC (docs list two) is refused, and nothing else is asked of QIEDEX', async () => {
    for (const impostor of [
      '0x88aBC76fd8e3d725139Ecc6BB75582aA3f14ec2D',
      '0xc2e433C144B934368640804402cB48924289CB30',
    ]) {
      const d = dex();
      const plan = await planPayWithQie(d, input({ token: { address: impostor } }));
      expect(plan).toMatchObject({ available: false, reason: 'token_unverified' });
      expect(d.calls).toEqual(['verified']);
    }
  });

  it('a token missing from the verified list is refused even if it is the expected address', async () => {
    const empty: VerifiedList = { tokens: verified.tokens.filter((t) => t.symbol !== 'QUSDC') };
    expect(await planPayWithQie(dex({ list: empty }), input())).toMatchObject({
      available: false,
      reason: 'token_unverified',
    });
  });

  it('the swap’s output token must be verified and must be the expected token', async () => {
    expect(
      await planPayWithQie(
        dex({
          swap: tweak((s) => {
            s.tokenOut.status = 'unverified';
          }),
        }),
        input(),
      ),
    ).toMatchObject({ reason: 'unsupported_route' });
    expect(
      await planPayWithQie(
        dex({
          swap: tweak((s) => {
            s.tokenOut.address = '0x88aBC76fd8e3d725139Ecc6BB75582aA3f14ec2D'.toLowerCase();
          }),
        }),
        input(),
      ),
    ).toMatchObject({ reason: 'unsupported_route' });
  });
});

describe('every field of the transaction QIEDEX builds is re-checked', () => {
  const refused = async (swap: Record<string, any>, over: Partial<PayWithQieInput> = {}) =>
    planPayWithQie(dex({ swap }), input(over));
  const expectRefused = async (plan: ReturnType<typeof refused>) => {
    const p = await plan;
    expect(p).toMatchObject({ available: false, reason: 'unsupported_route' });
  };

  it('another router, another target contract, another network', async () => {
    await expectRefused(
      refused(
        tweak((s) => {
          s.router = '0x1111111111111111111111111111111111111111';
        }),
      ),
    );
    await expectRefused(
      refused(
        tweak((s) => {
          s.tx.to = '0x1111111111111111111111111111111111111111';
        }),
      ),
    );
    await expectRefused(
      refused(
        tweak((s) => {
          s.tx.chainId = 1;
        }),
      ),
    );
  });

  it('tokens delivered to another wallet (recipient field or inside the call data)', async () => {
    await expectRefused(
      refused(
        tweak((s) => {
          s.recipient = '0x2222222222222222222222222222222222222222';
        }),
      ),
    );
    await expectRefused(
      refused(
        tweak((s) => {
          s.tx.data = data(5_000_000n, '0x2222222222222222222222222222222222222222');
        }),
      ),
    );
  });

  it('another amount (field or call data), another token in the path, a past deadline', async () => {
    await expectRefused(
      refused(
        tweak((s) => {
          s.amountOut = '4999999';
        }),
      ),
    );
    await expectRefused(
      refused(
        tweak((s) => {
          s.tx.data = data(6_000_000n, PAYER);
        }),
      ),
    );
    await expectRefused(
      refused(
        tweak((s) => {
          s.tx.data = data(5_000_000n, PAYER, '0x88aBC76fd8e3d725139Ecc6BB75582aA3f14ec2D');
        }),
      ),
    );
    await expectRefused(
      refused(
        tweak((s) => {
          s.tx.data = data(5_000_000n, PAYER, QUSDC, 1_000n);
        }),
      ),
    );
  });

  it('a value above the quoted maximum, below the expected cost, or garbage; call data that is not a swap', async () => {
    await expectRefused(
      refused(
        tweak((s) => {
          s.tx.value = '0x' + (BigInt(s.maxAmountIn) + 1n).toString(16);
        }),
      ),
    );
    await expectRefused(
      refused(
        tweak((s) => {
          s.tx.value = '0x1';
        }),
      ),
    );
    await expectRefused(
      refused(
        tweak((s) => {
          s.tx.value = 'lots';
        }),
      ),
    );
    await expectRefused(
      refused(
        tweak((s) => {
          s.tx.data = '0xdeadbeef';
        }),
      ),
    );
  });

  it('exact-input, a token (not native) input, another method, an approval step, a danger warning', async () => {
    await expectRefused(
      refused(
        tweak((s) => {
          s.tradeType = 'exactIn';
        }),
      ),
    );
    await expectRefused(
      refused(
        tweak((s) => {
          s.tokenIn.isNative = false;
        }),
      ),
    );
    await expectRefused(
      refused(
        tweak((s) => {
          s.method = 'swapExactETHForTokens';
        }),
      ),
    );
    await expectRefused(
      refused(
        tweak((s) => {
          s.approval = {
            needed: true,
            token: QUSDC,
            spender: ROUTER,
            amount: '1',
            currentAllowance: '0',
            tx: { to: QUSDC, data: '0x', value: '0x0', chainId: 1990 },
          };
        }),
      ),
    );
    await expectRefused(
      refused(
        tweak((s) => {
          s.requiresConfirmation = true;
          s.warnings = [{ code: 'ROUTER_MISMATCH', severity: 'danger', message: 'x' }];
        }),
      ),
    );
  });

  // What the live QIEDEX returned for a wallet holding less QIE than the swap needs (captured 26 Nov 2026 for 0.10 QUSDC).
  const LIVE_INSUFFICIENT = {
    code: 'INSUFFICIENT_BALANCE',
    severity: 'danger',
    message:
      'Sender balance 49968173750000000 is below the required 639327677757851889 (raw units).',
  };
  const LIVE_GAS_INFO = {
    code: 'KEEP_GAS_RESERVE',
    severity: 'info',
    message:
      'Leave native QIE for gas in addition to the swap value. balance.sufficient only checks the swap amount, not gas.',
  };

  it('QIEDEX saying the SENDER has too little QIE (INSUFFICIENT_BALANCE) is not a bad swap: the quote is still offered, with what the wallet needs', async () => {
    const swap = tweak((s) => {
      s.requiresConfirmation = true;
      s.warnings = [LIVE_GAS_INFO, LIVE_INSUFFICIENT];
      s.balance = {
        token: '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee',
        balance: '49968173750000000',
        sufficient: false,
      };
    });
    const plan = await planPayWithQie(dex({ swap }), input());
    expect(plan.available).toBe(true);
    if (!plan.available) return;
    // the wallet must hold the maximum plus the fee reserve: the page compares this with the wallet's own balance
    expect(BigInt(plan.qieNeededWei)).toBe(BigInt(plan.maxAmountInWei) + QIE_GAS_RESERVE_WEI);
    expect(plan.tx.to).toBe(ROUTER.toLowerCase());
  });

  it('a normal answer needs the maximum plus the fee reserve', async () => {
    const plan = await planPayWithQie(dex(), input());
    expect(plan.available && plan.qieNeededWei).toBe(
      (31_996_372_103_518_276_412n + QIE_GAS_RESERVE_WEI).toString(),
    );
  });

  it('INSUFFICIENT_BALANCE does not excuse any OTHER danger warning, or a confirmation request with no stated reason', async () => {
    await expectRefused(
      refused(
        tweak((s) => {
          s.requiresConfirmation = true;
          s.warnings = [
            LIVE_INSUFFICIENT,
            { code: 'ROUTER_MISMATCH', severity: 'danger', message: 'x' },
          ];
        }),
      ),
    );
    await expectRefused(
      refused(
        tweak((s) => {
          s.requiresConfirmation = true;
          s.warnings = [LIVE_GAS_INFO];
        }),
      ),
    );
  });

  it('a request that cannot be a sensible swap', async () => {
    expect(await planPayWithQie(dex(), input({ amountOutUnits: 0n }))).toMatchObject({
      available: false,
      reason: 'amount_invalid',
    });
    expect(await planPayWithQie(dex(), input({ amountOutUnits: 10_000_000_001n }))).toMatchObject({
      available: false,
      reason: 'amount_invalid',
    });
    expect(await planPayWithQie(dex(), input({ payer: 'not-an-address' }))).toMatchObject({
      available: false,
      reason: 'amount_invalid',
    });
  });
});

describe('when QIEDEX is down or refuses', () => {
  it.each(['list', 'quote', 'swap'] as const)(
    'a failure in %s turns the offer off with plain words, never a crash',
    async (fail) => {
      const plan = await planPayWithQie(dex({ fail }), input());
      expect(plan).toMatchObject({ available: false, reason: 'dex_unavailable' });
      expect(plan.available === false && plan.message).toMatch(/Pay in QUSDC/);
    },
  );
});
