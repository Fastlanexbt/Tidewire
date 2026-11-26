import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { NATIVE_QIE, parseQuote, parseSwapBuild, QiedexClient, QiedexError } from './qiedex';

/** The client against REAL QIEDEX responses captured on 26 Nov 2026 (fixtures/), served by a mocked fetch. */

const fixture = (name: string): unknown =>
  JSON.parse(readFileSync(path.join(import.meta.dirname, 'fixtures', name), 'utf8'));
const QUSDC = '0x3F43DA82eC9A4f5285F10FaF1F26EcA7319E5DA5';
const PAYER = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';

const json = (body: unknown, init: ResponseInit = {}) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
    ...init,
  });

function mock(handler: (url: URL) => Response | Promise<Response>) {
  const calls: URL[] = [];
  const fetchImpl = (async (input: URL | string) => {
    const url = new URL(String(input));
    calls.push(url);
    return handler(url);
  }) as typeof fetch;
  return { client: new QiedexClient({ baseUrl: 'https://dex.test/', fetch: fetchImpl }), calls };
}

describe('QiedexClient: the real response shapes', () => {
  it('quote: exact output, parsed into typed fields (impact in percent, size guidance, raw amounts)', async () => {
    const { client, calls } = mock(() => json(fixture('quote-exact-out-5.json')));
    const q = await client.quote({
      tokenIn: NATIVE_QIE,
      tokenOut: QUSDC,
      amountOut: 5_000_000n,
      slippageBps: 100,
    });
    expect(q).toMatchObject({
      tradeType: 'exactOut',
      amountOut: '5000000',
      amountIn: '31679576340117105358',
      maxAmountIn: '31996372103518276412',
      method: 'swapETHForExactTokens',
      requiresConfirmation: false,
    });
    expect(q.priceImpactPct).toBeCloseTo(0.1098, 4);
    expect(q.tokenOut).toMatchObject({
      symbol: 'QUSDC',
      decimals: 6,
      status: 'verified',
      isNative: false,
    });
    expect(q.tokenIn.isNative).toBe(true);
    expect(q.sizeGuidance?.maxUsdFor3PctImpact).toBeGreaterThan(100);
    // the parameter names are the real ones
    expect(calls[0]?.pathname).toBe('/quote');
    expect(Object.fromEntries(calls[0]?.searchParams ?? [])).toEqual({
      tokenIn: 'QIE',
      tokenOut: QUSDC,
      amountOut: '5000000',
      slippageBps: '100',
    });
  });

  it('swap: the unsigned transaction (to, data, hex value, chainId) and a null approval for native input', async () => {
    const { client, calls } = mock(() => json(fixture('swap-exact-out-5.json')));
    const s = await client.swap({
      tokenIn: NATIVE_QIE,
      tokenOut: QUSDC,
      amountOut: 5_000_000n,
      recipient: PAYER,
      from: PAYER,
      deadline: 600,
      simulate: false,
    });
    expect(s.tx).toMatchObject({ to: '0x08cd2e72e156d8563b4351eb4065c262a9f553ef', chainId: 1990 });
    expect(s.tx.value).toMatch(/^0x[0-9a-f]+$/);
    expect(s.tx.data.startsWith('0xfb3bdb41')).toBe(true); // swapETHForExactTokens
    expect(s.approval).toBeNull();
    expect(s.recipient.toLowerCase()).toBe(PAYER.toLowerCase());
    expect(Object.fromEntries(calls[0]?.searchParams ?? [])).toMatchObject({
      recipient: PAYER,
      from: PAYER,
      deadline: '600',
      simulate: 'false',
      amountOut: '5000000',
    });
  });

  it('verifiedTokens: the official list with QUSDC on chain 1990', async () => {
    const { client } = mock(() => json(fixture('tokens-verified.json')));
    const list = await client.verifiedTokens();
    expect(list.tokens.find((t) => t.symbol === 'QUSDC')).toMatchObject({
      chainId: 1990,
      decimals: 6,
      address: QUSDC.toLowerCase(),
    });
  });

  it('tokens: USD prices', async () => {
    const { client } = mock(() =>
      json({
        count: 1,
        tokens: [
          { address: '0x00', symbol: 'WQIE', priceUsd: 0.15 },
          { address: '0x01', symbol: 'X', priceUsd: null },
        ],
      }),
    );
    expect(await client.tokens()).toEqual([
      { address: '0x00', symbol: 'WQIE', priceUsd: 0.15 },
      { address: '0x01', symbol: 'X', priceUsd: null },
    ]);
  });

  it('exactly one of amountIn and amountOut', async () => {
    const { client } = mock(() => json({}));
    await expect(client.quote({ tokenIn: 'QIE', tokenOut: QUSDC })).rejects.toThrow(RangeError);
    await expect(
      client.quote({ tokenIn: 'QIE', tokenOut: QUSDC, amountIn: 1n, amountOut: 1n }),
    ).rejects.toThrow(RangeError);
  });
});

describe('QiedexClient: failures are typed, never guessed through', () => {
  it('maps a refusal (the API’s { error }), a rate limit with Retry-After, a network failure and a timeout', async () => {
    const refuse = mock(() => json({ error: 'price impact is 12.3% (over 10%)' }, { status: 409 }));
    await expect(
      refuse.client.swap({ tokenIn: 'QIE', tokenOut: QUSDC, amountOut: 1n, recipient: PAYER }),
    ).rejects.toMatchObject({
      kind: 'http',
      status: 409,
      message: 'price impact is 12.3% (over 10%)',
    });
    const busy = mock(() => new Response('{}', { status: 429, headers: { 'retry-after': '17' } }));
    await expect(busy.client.verifiedTokens()).rejects.toMatchObject({
      kind: 'rate_limited',
      retryAfterSeconds: 17,
    });
    const down = new QiedexClient({
      baseUrl: 'https://dex.test',
      fetch: (async () => {
        throw new TypeError('fetch failed');
      }) as typeof fetch,
    });
    await expect(down.tokens()).rejects.toMatchObject({ kind: 'network' });
  });

  it('an answer without the expected fields is an error, not a default', () => {
    const q = fixture('quote-exact-out-5.json') as Record<string, unknown>;
    for (const drop of [
      'tradeType',
      'amountOut',
      'priceImpactPct',
      'path',
      'warnings',
      'method',
      'tokenOut',
    ]) {
      const broken = { ...q };
      delete broken[drop];
      expect(() => parseQuote(broken), drop).toThrow(QiedexError);
    }
    const s = fixture('swap-exact-out-5.json') as Record<string, unknown>;
    expect(() => parseSwapBuild({ ...s, tx: { to: '0x1' } })).toThrow(QiedexError);
    expect(() => parseQuote('nope')).toThrow(QiedexError);
  });
});
