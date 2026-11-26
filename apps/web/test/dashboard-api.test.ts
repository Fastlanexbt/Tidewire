import { createVerifiedWallet, randomAddress, randomTxHash } from '@tidewire/core/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GET as networkFee } from '@/app/api/v1/network-fee/route';
import { GET as exportCsv } from '@/app/api/v1/payments/export.csv/route';
import { GET as dashboard } from '@/app/api/v1/dashboard/summary/route';
import { registerAndSignIn } from './actors';
import type { Person } from './actors';
import { APP_URL, call, closeHarness, createHarness, freshIp } from './harness';
import type { Harness } from './harness';

let h: Harness;
let owner: Person;
let other: Person;
beforeAll(async () => {
  h = createHarness();
  [owner, other] = await Promise.all([
    registerAndSignIn(h, 'BUSINESS'),
    registerAndSignIn(h, 'BUSINESS'),
  ]);
});
afterAll(async () => {
  await closeHarness(h);
});

const NOW = () => h.clock.now();
async function put(
  orgId: string,
  p: {
    direction: 'IN' | 'OUT';
    status: 'COMPLETED' | 'SETTLING';
    amount: bigint;
    fee: bigint;
    description?: string;
    kind?: 'INVOICE' | 'PAYOUT';
  },
) {
  return h.db.payment.create({
    data: {
      organizationId: orgId,
      direction: p.direction,
      kind: p.kind ?? (p.direction === 'IN' ? 'INVOICE' : 'PAYOUT'),
      status: p.status,
      ref: randomTxHash(),
      chainId: 31337,
      tokenAddress: '0x5FbDB2315678afecb367f032d93F642f64180aa3',
      tokenSymbol: 'mQUSDC',
      tokenDecimals: 6,
      quotedAmountUnits: p.amount.toString(),
      amountUnits: p.amount.toString(),
      feeUnits: p.fee.toString(),
      netUnits: (p.direction === 'IN' ? p.amount - p.fee : p.amount + p.fee).toString(),
      feeBpsQuoted: 50,
      beneficiaryAddress: randomAddress(),
      description: p.description,
      txHash: p.status === 'COMPLETED' ? randomTxHash() : null,
      completedAt: p.status === 'COMPLETED' ? NOW() : null,
      createdAt: NOW(),
    },
  });
}

describe('GET /api/v1/dashboard/summary', () => {
  it('needs a session; a new organization is "new" with an honest empty chart', async () => {
    expect((await call(dashboard, '/api/v1/dashboard/summary')).status).toBe(401);
    const r = await call(dashboard, '/api/v1/dashboard/summary', { cookie: owner.cookie });
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({
      range: '30d',
      isNew: true,
      checklist: { wallet: false, recipient: false, invoice: false },
    });
    expect(r.json.series).toHaveLength(30);
    expect(r.json.collected).toEqual({ units: '0', display: '0.00' });
    expect(r.json.balances).toEqual({ wallets: [], totalQusdc: null });
  });

  it('returns exact sums as strings, honours the range, and never turns an unreadable balance into zero', async () => {
    await createVerifiedWallet(h.db, owner.orgId);
    await put(owner.orgId, {
      direction: 'IN',
      status: 'COMPLETED',
      amount: 1_000_500_000n,
      fee: 5_002_500n,
    });
    await put(owner.orgId, {
      direction: 'OUT',
      status: 'COMPLETED',
      amount: 250_000_000n,
      fee: 625_000n,
    });
    await put(owner.orgId, {
      direction: 'OUT',
      status: 'SETTLING',
      amount: 1_000_000n,
      fee: 2_500n,
    });
    const r = await call(dashboard, '/api/v1/dashboard/summary?range=7d', { cookie: owner.cookie });
    expect(r.json).toMatchObject({
      range: '7d',
      isNew: false,
      collected: { units: '1000500000', display: '1,000.50' },
      paidOut: { units: '250000000', display: '250.00' },
      fees: { units: '5627500', display: '5.6275' },
      counts: { pending: 1, completed: 2, failed: 0 },
    });
    expect(r.json.series).toHaveLength(7);
    expect(r.json.recent).toHaveLength(3);
    expect(r.json.recent[0].counterparty).toBeNull();
    // No node is running in the tests: the balance is "unavailable" (null), never 0.
    expect(r.json.balances.wallets).toHaveLength(1);
    expect(r.json.balances.wallets[0]).toMatchObject({ qusdc: null, qie: null });
    expect(r.json.balances.totalQusdc).toBeNull();
    expect(
      (await call(dashboard, '/api/v1/dashboard/summary?range=1y', { cookie: owner.cookie }))
        .status,
    ).toBe(422);
  });

  it('another organization sees none of it', async () => {
    const r = await call(dashboard, '/api/v1/dashboard/summary', { cookie: other.cookie });
    expect(r.json.collected.units).toBe('0');
    expect(r.json.recent).toEqual([]);
  });
});

describe('GET /api/v1/payments/export.csv', () => {
  const download = (cookie: string, query = '') =>
    exportCsv(
      new Request(`${APP_URL}/api/v1/payments/export.csv${query}`, {
        headers: { cookie, 'x-forwarded-for': freshIp() },
      }),
      { params: Promise.resolve({}) },
    );

  it('streams the filtered payments as CSV, with a BOM, plain amounts and no formulas', async () => {
    const o = await registerAndSignIn(h, 'BUSINESS');
    await put(o.orgId, {
      direction: 'IN',
      status: 'COMPLETED',
      amount: 1_250_000_000n,
      fee: 6_250_000n,
      description: '=HYPERLINK("http://evil","x")',
    });
    await put(o.orgId, {
      direction: 'OUT',
      status: 'COMPLETED',
      amount: 40_000_000n,
      fee: 100_000n,
      description: '@SUM(1)',
    });
    const all = await download(o.cookie);
    expect(all.status).toBe(200);
    expect(all.headers.get('content-type')).toContain('text/csv');
    expect(all.headers.get('content-disposition')).toContain('attachment');
    // fetch's text() drops a leading BOM, so check the bytes: EF BB BF, then the header.
    const bytes = new Uint8Array(await all.arrayBuffer());
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const raw = new TextDecoder('utf-8', { ignoreBOM: false }).decode(bytes);
    const lines = raw.trim().split('\r\n');
    expect(lines[0]).toBe(
      'date,type,counterparty,reference,status,amount,fee,total,token,transaction_id,completed_at',
    );
    expect(lines).toHaveLength(3);
    expect(raw).toContain(`"'=HYPERLINK(""http://evil"",""x"")"`);
    expect(raw).toContain(`,'@SUM(1),`);
    expect(lines.some((l) => l.includes('Incoming') && l.includes(',1250.00,6.25,1243.75,'))).toBe(
      true,
    );
    expect(lines.some((l) => l.includes('Outgoing') && l.includes(',40.00,0.10,40.10,'))).toBe(
      true,
    );
    expect(lines.slice(1).every((l) => !/(^|,)[=+\-@]/.test(l.split(',')[3] ?? ''))).toBe(true);

    const incoming = (await (await download(o.cookie, '?direction=IN')).text())
      .replace(/^\uFEFF/, '')
      .trim()
      .split('\r\n');
    expect(incoming).toHaveLength(2);
    expect(incoming[1]).toContain('Incoming');
    const none = (await (await download(o.cookie, '?q=no-such-thing')).text()).trim().split('\r\n');
    expect(none).toHaveLength(1); // the header only
  });

  it('needs a session and exports only my organization’s payments', async () => {
    expect((await call(exportCsv, '/api/v1/payments/export.csv')).status).toBe(401);
    const text = await (await download(other.cookie)).text();
    expect(text.trim().split('\r\n')).toHaveLength(1);
  });

  it('is paged: more than one page of rows is written in full', async () => {
    const o = await registerAndSignIn(h, 'BUSINESS');
    await h.db.payment.createMany({
      data: Array.from({ length: 520 }, (_, i) => ({
        organizationId: o.orgId,
        direction: 'OUT' as const,
        kind: 'PAYOUT' as const,
        status: 'COMPLETED' as const,
        ref: randomTxHash(),
        chainId: 31337,
        tokenAddress: '0x5FbDB2315678afecb367f032d93F642f64180aa3',
        tokenSymbol: 'mQUSDC',
        tokenDecimals: 6,
        quotedAmountUnits: '1000000',
        amountUnits: '1000000',
        feeUnits: '0',
        netUnits: '1000000',
        feeBpsQuoted: 0,
        beneficiaryAddress: randomAddress(),
        txHash: randomTxHash(),
        completedAt: NOW(),
        createdAt: new Date(NOW().getTime() - i * 1000),
      })),
    });
    const text = (await (await download(o.cookie)).text())
      .replace(/^\uFEFF/, '')
      .trim()
      .split('\r\n');
    expect(text).toHaveLength(521);
    expect(new Set(text.slice(1).map((l) => l.split(',').at(-2))).size).toBe(520); // every Transaction ID once
  });
});

describe('GET /api/v1/network-fee', () => {
  it('passes the estimate through, or says it is unavailable and why; refuses unknown actions', async () => {
    const hidden = await call(networkFee, '/api/v1/network-fee?action=batch&lines=25', {
      cookie: owner.cookie,
    });
    expect(hidden.json).toEqual({ available: false, reason: 'no_feed' });
    expect((await call(networkFee, '/x?action=teleport', { cookie: owner.cookie })).status).toBe(
      422,
    );
    expect(
      (await call(networkFee, '/x?action=batch&lines=0', { cookie: owner.cookie })).status,
    ).toBe(422);
    expect((await call(networkFee, '/x?action=batch')).status).toBe(401);

    h.deps.networkFee = async (input) => ({
      available: true,
      usd: { units: String(input.lines ?? 1), display: `about ${input.action} USD` },
      source: 'qiedex',
      ageSeconds: 5,
    });
    const shown = await call(networkFee, '/x?action=payout&lines=3', { cookie: owner.cookie });
    expect(shown.json).toEqual({
      available: true,
      usd: { units: '3', display: 'about payout USD' },
      source: 'qiedex',
      ageSeconds: 5,
    });
  });
});
