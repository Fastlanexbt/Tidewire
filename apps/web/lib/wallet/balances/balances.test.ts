import { describe, expect, it } from 'vitest';
import { formatAsset, formatQie, formatUsd, totalFigure } from './format';
import { createPollingStore } from './polling-store';
import { buildBalanceView } from './view';
import type { BalanceSnapshot } from './view';
import type { Entry } from './polling-store';
import type { QiePriceView } from './format';

/** The shared balance rules: the polling store, how amounts are written, the total, and every state of the view. */

const E18 = 10n ** 18n;
const ready = (value: BalanceSnapshot, refreshFailed = false): Entry<BalanceSnapshot> => ({
  status: 'ready',
  value,
  at: 1,
  refreshFailed,
});
const snap = (qieWei: bigint, tokenUnits: bigint | null): BalanceSnapshot => ({
  qieWei,
  tokenUnits,
  tokenDecimals: 6,
});
const PRICE: QiePriceView = { answer: 16_000_000n, decimals: 8 }; // 0.16 USD per QIE
const priceReady: Entry<QiePriceView | null> = {
  status: 'ready',
  value: PRICE,
  at: 1,
  refreshFailed: false,
};
const priceNone: Entry<QiePriceView | null> = {
  status: 'ready',
  value: null,
  at: 1,
  refreshFailed: false,
};

const base = {
  address: '0xe2d6000000000000000000000000000000009C65',
  source: 'connected' as const,
  connecting: false,
  price: priceReady,
  tokenSymbol: 'QUSDC',
  tokenDecimals: 6,
};

describe('how balances are written', () => {
  it('a balance that is not zero is NEVER written as 0.00', () => {
    expect(formatAsset(1n, 6)).toBe('0.000001');
    expect(formatAsset(4n, 6)).toBe('0.000004');
    expect(formatQie(1n)).toBe('<0.000001'); // a single wei: smaller than anything shown
    expect(formatQie(999_999_999_999n)).toBe('<0.000001');
    expect(formatQie(1_000_000_000_000n)).toBe('0.000001');
    expect(formatQie(10_000_000_000_000_000n)).toBe('0.01');
  });

  it('zero is "0.00", and larger amounts keep up to 6 decimals cut down (never rounded up)', () => {
    expect(formatAsset(0n, 6)).toBe('0.00');
    expect(formatQie(0n)).toBe('0.00');
    expect(formatQie(12_345_678_999_999_999_999n)).toBe('12.345678'); // cut, not 12.345679
    expect(formatQie(12_345_600_000_000_000_000n)).toBe('12.3456');
    expect(formatAsset(2_500_000n, 6)).toBe('2.50');
  });

  it('dollars: two decimals from one dollar up, more below so a few cents never read 0.00', () => {
    expect(formatUsd(12_345_678n, 6)).toBe('12.34');
    expect(formatUsd(5_000n, 6)).toBe('0.005');
    expect(formatUsd(3n, 6)).toBe('0.000003');
  });
});

describe('the total balance', () => {
  it('is QUSDC plus QIE at the price, in dollars', () => {
    // 10 QIE * 0.16 = 1.60 USD, plus 2.50 QUSDC
    const t = totalFigure({
      qieWei: 10n * E18,
      tokenUnits: 2_500_000n,
      tokenDecimals: 6,
      price: PRICE,
    });
    expect(t).toEqual({ kind: 'usd', display: '4.10', note: null });
  });

  it('with QIE and NO reliable price shows the QIE amount and says the dollar value is unavailable, never 0.00', () => {
    const t = totalFigure({
      qieWei: 12_345_600_000_000_000_000n,
      tokenUnits: 0n,
      tokenDecimals: 6,
      price: null,
    });
    expect(t).toEqual({ kind: 'qie', display: '12.3456', note: 'USD value unavailable' });
  });

  it('with no QIE the price does not matter: the total is the QUSDC alone', () => {
    expect(
      totalFigure({ qieWei: 0n, tokenUnits: 7_250_000n, tokenDecimals: 6, price: null }),
    ).toEqual({
      kind: 'usd',
      display: '7.25',
      note: null,
    });
    expect(totalFigure({ qieWei: 0n, tokenUnits: 0n, tokenDecimals: 6, price: null }).display).toBe(
      '0.00',
    );
  });

  it('a few QIE worth cents is not 0.00', () => {
    const t = totalFigure({
      qieWei: 10_000_000_000_000_000n,
      tokenUnits: 0n,
      tokenDecimals: 6,
      price: PRICE,
    }); // 0.01 QIE = 0.0016 USD
    expect(t.display).toBe('0.0016');
  });
});

describe('every state of the balance view', () => {
  it('disconnected: no wallet connected and none linked', () => {
    expect(buildBalanceView({ ...base, address: null, source: null, balances: undefined })).toEqual(
      { kind: 'disconnected' },
    );
  });

  it('a connection that is still being restored is loading, not "disconnected"', () => {
    expect(
      buildBalanceView({
        ...base,
        address: null,
        source: null,
        connecting: true,
        balances: undefined,
      }),
    ).toEqual({
      kind: 'loading',
      address: null,
    });
  });

  it('loading: the first read', () => {
    expect(buildBalanceView({ ...base, balances: { status: 'loading' } }).kind).toBe('loading');
    expect(buildBalanceView({ ...base, balances: undefined }).kind).toBe('loading');
  });

  it('error: the first read failed', () => {
    expect(buildBalanceView({ ...base, balances: { status: 'error' } })).toEqual({
      kind: 'error',
      address: base.address,
    });
  });

  it('connected with zero: both assets 0.00 and an empty-wallet state, NOT a connect prompt', () => {
    const v = buildBalanceView({ ...base, balances: ready(snap(0n, 0n)) });
    expect(v).toMatchObject({
      kind: 'ready',
      source: 'connected',
      empty: true,
      token: { display: '0.00' },
      qie: { display: '0.00' },
    });
  });

  it('QIE only: the QIE balance is shown and the total is its dollar value', () => {
    const v = buildBalanceView({ ...base, balances: ready(snap(12_345_600_000_000_000_000n, 0n)) });
    expect(v).toMatchObject({
      kind: 'ready',
      empty: false,
      qie: { display: '12.3456' },
      token: { symbol: 'QUSDC', display: '0.00' },
      total: { kind: 'usd', display: '1.97' },
    });
  });

  it('QIE only and no price: the QIE amount is the figure, with "USD value unavailable"', () => {
    const v = buildBalanceView({
      ...base,
      price: priceNone,
      balances: ready(snap(12_345_600_000_000_000_000n, 0n)),
    });
    expect(v).toMatchObject({
      kind: 'ready',
      total: { kind: 'qie', display: '12.3456', note: 'USD value unavailable' },
    });
  });

  it('a price still loading is not called "unavailable"', () => {
    const v = buildBalanceView({
      ...base,
      price: { status: 'loading' },
      balances: ready(snap(E18, 0n)),
    });
    expect(v).toMatchObject({
      kind: 'ready',
      total: { kind: 'qie', note: 'Getting the USD value…' },
    });
  });

  it('QUSDC only: the total is the QUSDC, whatever the price', () => {
    for (const price of [priceReady, priceNone, undefined]) {
      const v = buildBalanceView({ ...base, price, balances: ready(snap(0n, 42_500_000n)) });
      expect(v).toMatchObject({
        kind: 'ready',
        token: { display: '42.50' },
        qie: { display: '0.00' },
        total: { kind: 'usd', display: '42.50' },
      });
    }
  });

  it('both: dollars = QUSDC + QIE x price, and each asset is listed', () => {
    const v = buildBalanceView({ ...base, balances: ready(snap(10n * E18, 2_500_000n)) });
    expect(v).toMatchObject({
      kind: 'ready',
      qie: { display: '10.00' },
      token: { display: '2.50' },
      total: { display: '4.10' },
    });
  });

  it('a failed RE-read keeps the last balance and says so; the account\'s own wallet is "linked", not "connected"', () => {
    const v = buildBalanceView({
      ...base,
      source: 'linked',
      balances: ready(snap(E18, 5_000_000n), true),
    });
    expect(v).toMatchObject({
      kind: 'ready',
      source: 'linked',
      refreshFailed: true,
      token: { display: '5.00' },
    });
  });

  it('a token that this network does not have is "Unavailable", not zero', () => {
    const v = buildBalanceView({
      ...base,
      balances: ready({ qieWei: E18, tokenUnits: null, tokenDecimals: 6 }),
    });
    expect(v).toMatchObject({ kind: 'ready', token: { display: 'Unavailable' } });
  });
});

describe('the polling store', () => {
  function makeStore() {
    const calls: string[] = [];
    const timers = new Map<number, () => void>();
    let nextTimer = 1;
    const answers: Array<() => Promise<number>> = [];
    const store = createPollingStore<number, void>({
      load: (key) => {
        calls.push(key);
        const next = answers.shift();
        return next ? next() : Promise.resolve(calls.length);
      },
      intervalMs: 20_000,
      setTimer: (fn) => {
        timers.set(nextTimer, fn);
        return nextTimer++;
      },
      clearTimer: (id) => void timers.delete(id as number),
    });
    return { store, calls, timers, answers };
  }
  const flush = () => new Promise((r) => setTimeout(r, 0));

  it('loads on the first subscribe, and two subscribers of one key share ONE load', async () => {
    const { store, calls } = makeStore();
    let changes = 0;
    const off1 = store.subscribe('a', undefined, () => changes++);
    const off2 = store.subscribe('a', undefined, () => changes++);
    expect(store.get('a')).toEqual({ status: 'loading' });
    await flush();
    expect(calls).toEqual(['a']);
    expect(store.get('a')).toMatchObject({ status: 'ready', value: 1, refreshFailed: false });
    expect(changes).toBe(2); // both listeners told once
    off1();
    off2();
  });

  it('re-loads on the 20 second timer and on refresh(), and the timer stops with the last subscriber', async () => {
    const { store, calls, timers } = makeStore();
    const off = store.subscribe('a', undefined, () => undefined);
    await flush();
    [...timers.values()][0]?.(); // the 20 s tick
    await flush();
    await store.refresh('a');
    expect(calls).toEqual(['a', 'a', 'a']);
    expect(timers.size).toBe(1);
    off();
    expect(timers.size).toBe(0);
    expect(store.get('a')).toBeUndefined();
  });

  it('a failed first load is an error; a failed RE-load keeps the last good value', async () => {
    const { store, answers } = makeStore();
    answers.push(() => Promise.reject(new Error('rpc down')));
    const off = store.subscribe('a', undefined, () => undefined);
    await flush();
    expect(store.get('a')).toEqual({ status: 'error' });
    await store.refresh('a'); // now it works
    expect(store.get('a')).toMatchObject({ status: 'ready' });
    answers.push(() => Promise.reject(new Error('rpc down again')));
    await store.refresh('a');
    expect(store.get('a')).toMatchObject({ status: 'ready', refreshFailed: true });
    await store.refresh('a');
    expect(store.get('a')).toMatchObject({ status: 'ready', refreshFailed: false });
    off();
  });

  it('refresh() with no key re-reads everything being watched', async () => {
    const { store, calls } = makeStore();
    const a = store.subscribe('a', undefined, () => undefined);
    const b = store.subscribe('b', undefined, () => undefined);
    await flush();
    await store.refresh();
    expect(calls.sort()).toEqual(['a', 'a', 'b', 'b']);
    a();
    b();
  });
});
