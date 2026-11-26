/* eslint-disable @typescript-eslint/no-explicit-any -- the helpers read loosely typed JSON from the real responses */
import { applyChainEvent } from '@tidewire/core';
import { serviceCtx } from '@tidewire/core/system';
import {
  createVerifiedWallet,
  eventFor,
  randomAddress,
  randomTxHash,
} from '@tidewire/core/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { POST as cancelBatch } from '@/app/api/v1/batches/[id]/cancel/route';
import { GET as reportCsv } from '@/app/api/v1/batches/[id]/report.csv/route';
import { GET as getBatch } from '@/app/api/v1/batches/[id]/route';
import { POST as submitted } from '@/app/api/v1/batches/[id]/submitted/route';
import { GET as txParams } from '@/app/api/v1/batches/[id]/tx-params/route';
import { GET as batchList, POST as createBatch } from '@/app/api/v1/batches/route';
import { GET as template } from '@/app/api/v1/batches/template.csv/route';
import { POST as validate } from '@/app/api/v1/batches/validate/route';
import { registerAndSignIn } from './actors';
import type { Person } from './actors';
import {
  APP_URL,
  call,
  closeHarness,
  createHarness,
  freshIp,
  TEST_PAYOUT_CONFIG,
  uuid,
} from './harness';
import type { Harness } from './harness';

let h: Harness;
let owner: Person;
let other: Person;
let sender: string;
beforeAll(async () => {
  h = createHarness();
  [owner, other] = await Promise.all([
    registerAndSignIn(h, 'BUSINESS'),
    registerAndSignIn(h, 'BUSINESS'),
  ]);
  sender = randomAddress();
  await createVerifiedWallet(h.db, owner.orgId, sender, 31337);
  await createVerifiedWallet(h.db, other.orgId);
});
afterAll(async () => {
  await closeHarness(h);
});

const idem = () => ({ 'idempotency-key': uuid() });
const csv = (lines: string[]) => ['name,email,wallet,amount,reference', ...lines].join('\n');
const goodLines = (n: number) =>
  Array.from(
    { length: n },
    (_, i) => `Payee ${i + 1},p${i + 1}@example.com,${randomAddress()},${20 + i}.00,Ref ${i + 1}`,
  );

async function upload(cookie: string | undefined, content: BlobPart | null, ip = freshIp()) {
  const form = new FormData();
  if (content !== null) form.set('file', new File([content], 'batch.csv', { type: 'text/csv' }));
  const res = await validate(
    new Request(`${APP_URL}/api/v1/batches/validate`, {
      method: 'POST',
      headers: { origin: APP_URL, 'x-forwarded-for': ip, ...(cookie ? { cookie } : {}) },
      body: form,
    }),
    { params: Promise.resolve({}) },
  );
  return { status: res.status, json: (await res.json()) as Record<string, any> };
}

const rowsOf = (v: Record<string, any>) =>
  (
    v.rows as {
      name: string;
      email: string;
      wallet: string;
      amount: string;
      reference: string;
      errors: unknown[];
    }[]
  )
    .filter((r) => r.errors.length === 0)
    .map(({ name, email, wallet, amount, reference }) => ({
      name,
      email,
      wallet,
      amount,
      reference,
    }));

async function newBatch(n = 3, lines = goodLines(n)) {
  const v = await upload(owner.cookie, csv(lines));
  expect(v.status, JSON.stringify(v.json)).toBe(200);
  const created = await call(createBatch, '/api/v1/batches', {
    body: { name: 'March payroll', fileName: 'march.csv', rows: rowsOf(v.json) },
    cookie: owner.cookie,
    headers: idem(),
  });
  expect(created.status, JSON.stringify(created.json)).toBe(201);
  return created.json as { batch: Record<string, any>; tx: Record<string, any> };
}

describe('validate (multipart, stores nothing)', () => {
  it('needs a session; shows each row with its errors and the totals of the valid ones', async () => {
    expect((await upload(undefined, csv(goodLines(1)))).status).toBe(401);
    const lines = goodLines(5);
    lines[1] = `Bad Address,,0x123,10.00,`;
    lines[3] = `Too Precise,,${randomAddress()},1.1234567,`;
    const r = await upload(owner.cookie, csv(lines));
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ validCount: 3, errorCount: 2, feeBps: 25, newRecipients: 3 });
    expect(
      r.json.rows.map((x: { errors: { code: string }[] }) => x.errors.map((e) => e.code)),
    ).toEqual([[], ['invalid_address'], [], ['amount_too_many_decimals'], []]);
    expect(r.json.rows[0].row).toBe(2); // spreadsheet numbering: the header is row 1
    // valid rows: 20.00 + 22.00 + 24.00 = 66.00; fee 0.25% per line
    expect(r.json.total.display).toBe('66.00');
    expect(r.json.fee.units).toBe('165000'); // 0.05 + 0.055 + 0.06 = 0.165
    expect(r.json.senderPays.units).toBe('66165000');
    expect(await h.db.batch.count({ where: { organizationId: owner.orgId } })).toBe(0);
  });

  it('refuses a missing file, a file with the wrong columns, too many rows and a huge file, with plain 422 messages', async () => {
    const none = await upload(owner.cookie, null);
    expect(none.status).toBe(422);
    const cols = await upload(owner.cookie, 'a,b\n1,2');
    expect(cols.status).toBe(422);
    expect(cols.json.detail).toMatch(/Missing: name, wallet, amount/);
    const many = await upload(owner.cookie, csv(goodLines(201)));
    expect(many.status).toBe(422);
    expect(many.json.detail).toMatch(/at most 200/);
    const big = await upload(owner.cookie, `name,wallet,amount\n${'x'.repeat(1024 * 1024 + 10)}`);
    expect(big.status).toBe(422);
  });

  it('flags your own wallet and an existing recipient (matched, not duplicated)', async () => {
    const known = randomAddress();
    await h.db.recipient.create({
      data: {
        organizationId: owner.orgId,
        chainId: 31337,
        type: 'BUSINESS',
        name: 'Known Ltd',
        walletAddress: known,
      },
    });
    const r = await upload(owner.cookie, csv([`Me,,${sender},5.00,`, `Known,,${known},5.00,`]));
    expect(r.json.rows[0].errors[0].code).toBe('wallet_is_own_wallet');
    expect(r.json.rows[1]).toMatchObject({ existingRecipient: true, errors: [] });
    expect(r.json.newRecipients).toBe(0);
  });

  it('the template downloads as CSV and its placeholder wallets are refused if uploaded as they are', async () => {
    const t = await template(
      new Request(`${APP_URL}/x`, {
        headers: { cookie: owner.cookie, 'x-forwarded-for': freshIp() },
      }),
      { params: Promise.resolve({}) },
    );
    expect(t.headers.get('content-type')).toContain('text/csv');
    const text = await t.text();
    expect(text).toContain('name,email,wallet,amount,reference');
    const r = await upload(owner.cookie, text);
    expect(r.json).toMatchObject({ validCount: 0, errorCount: 2 });
  });
});

describe('create → tx-params → submitted → report', () => {
  it('creates the batch (Idempotency-Key required, replayed on repeat) with the exact transaction values', async () => {
    const lines = goodLines(4);
    const v = await upload(owner.cookie, csv(lines));
    const body = { name: 'April', fileName: 'april.csv', rows: rowsOf(v.json) };
    expect((await call(createBatch, '/x', { body, cookie: owner.cookie })).status).toBe(422); // no key
    const key = uuid();
    const first = await call(createBatch, '/x', {
      body,
      cookie: owner.cookie,
      headers: { 'idempotency-key': key },
    });
    expect(first.status).toBe(201);
    expect(first.json.batch).toMatchObject({
      status: 'AWAITING_FUNDING',
      rowCount: 4,
      name: 'April',
    });
    const again = await call(createBatch, '/x', {
      body,
      cookie: owner.cookie,
      headers: { 'idempotency-key': key },
    });
    expect(again.headers.get('idempotency-replayed')).toBe('true');
    expect(again.json.batch.id).toBe(first.json.batch.id);
    expect(await h.db.batch.count({ where: { organizationId: owner.orgId, name: 'April' } })).toBe(
      1,
    );

    const tx = first.json.tx;
    expect(tx).toMatchObject({
      chainId: 31337,
      router: TEST_PAYOUT_CONFIG.router,
      token: TEST_PAYOUT_CONFIG.token.address,
    });
    expect(tx.refs).toHaveLength(4);
    expect(tx.amounts).toEqual(['20000000', '21000000', '22000000', '23000000']);
    expect(tx.total.units).toBe('86000000');
    expect(tx.senderPays.units).toBe(String(86_000_000n + 215_000n)); // 0.05 + 0.0525 + 0.055 + 0.0575 = 0.215
    // The stored call is rebuilt identically on reload.
    const rebuilt = await call(txParams, '/x', {
      params: { id: first.json.batch.id },
      cookie: owner.cookie,
    });
    expect(rebuilt.json).toEqual(tx);
  });

  it('refuses invalid rows on the server even if the browser sent them, and says which row', async () => {
    const bad = await call(createBatch, '/x', {
      body: { name: 'x', fileName: 'x.csv', rows: [{ name: 'a', wallet: '0x1', amount: '5' }] },
      cookie: owner.cookie,
      headers: idem(),
    });
    expect(bad.status).toBe(422);
    expect(bad.json.detail).toMatch(/row 2/);
    const over = await call(createBatch, '/x', {
      body: {
        name: 'x',
        fileName: 'x.csv',
        rows: goodLines(201).map((l) => {
          const [name, email, wallet, amount, reference] = l.split(',');
          return { name, email, wallet, amount, reference };
        }),
      },
      cookie: owner.cookie,
      headers: idem(),
    });
    expect(over.status).toBe(422);
  });

  it('submitted moves every line to SETTLING (only the indexer completes), and the indexer then completes lines and batch', async () => {
    const { batch } = await newBatch(3);
    const hash = randomTxHash();
    expect(
      (
        await call(submitted, '/x', {
          method: 'POST',
          params: { id: batch.id },
          body: { txHash: '0x12' },
          cookie: owner.cookie,
        })
      ).status,
    ).toBe(422);
    const sent = await call(submitted, '/x', {
      method: 'POST',
      params: { id: batch.id },
      body: { txHash: hash },
      cookie: owner.cookie,
    });
    expect(sent.status, JSON.stringify(sent.json)).toBe(200);
    expect(sent.json).toMatchObject({
      status: 'SETTLING',
      txHash: hash,
      counts: { completed: 0, open: 3 },
    });
    expect(sent.json.lines.every((l: { status: string }) => l.status === 'SETTLING')).toBe(true);
    // a repeat of the same report is harmless
    expect(
      (
        await call(submitted, '/x', {
          method: 'POST',
          params: { id: batch.id },
          body: { txHash: hash },
          cookie: owner.cookie,
        })
      ).status,
    ).toBe(200);

    // The indexer: one PayoutSettled per line from the linked wallet, then BatchSettled.
    const indexer = serviceCtx({ actor: { kind: 'indexer' } }, h.db, { clock: h.clock });
    const lines = await h.db.payment.findMany({
      where: { batchId: batch.id },
      orderBy: { id: 'asc' },
    });
    for (const [i, l] of lines.entries()) {
      const r = await applyChainEvent(
        indexer,
        eventFor(
          { ...l, amountUnits: l.quotedAmountUnits },
          {
            from: sender,
            txHash: hash,
            logIndex: i,
            fee: (BigInt(l.quotedAmountUnits.toString()) * 25n) / 10_000n,
          },
        ),
      );
      expect(r.kind).toBe('settled');
    }
    await applyChainEvent(indexer, {
      chainId: 31337,
      contract: TEST_PAYOUT_CONFIG.router,
      eventName: 'BatchSettled',
      txHash: hash,
      logIndex: 3,
      blockNumber: 90n,
      blockTime: new Date(),
      ref: batch.ref ?? (await h.db.batch.findUniqueOrThrow({ where: { id: batch.id } })).ref,
      from: sender,
      token: TEST_PAYOUT_CONFIG.token.address,
      amount: 0n,
      fee: 0n,
      count: 3,
    });
    const done = await call(getBatch, '/x', { params: { id: batch.id }, cookie: owner.cookie });
    expect(done.json).toMatchObject({
      status: 'COMPLETED',
      counts: { completed: 3, failed: 0, open: 0 },
    });
    expect(done.json.lines.map((l: { position: number }) => l.position)).toEqual([1, 2, 3]);
    expect(done.json.lines.every((l: { txHash: string }) => l.txHash === hash)).toBe(true);
  });

  it('the report downloads as CSV with every line, the Transaction ID and no formulas', async () => {
    const lines = goodLines(2);
    lines[0] = `=cmd|' /C calc'!A0,,${randomAddress()},20.00,+1+1`;
    const { batch } = await newBatch(2, lines);
    const hash = randomTxHash();
    await call(submitted, '/x', {
      method: 'POST',
      params: { id: batch.id },
      body: { txHash: hash },
      cookie: owner.cookie,
    });
    const res = await reportCsv(
      new Request(`${APP_URL}/x`, {
        headers: { cookie: owner.cookie, 'x-forwarded-for': freshIp() },
      }),
      { params: Promise.resolve({ id: batch.id }) },
    );
    expect(res.headers.get('content-type')).toContain('text/csv');
    expect(res.headers.get('content-disposition')).toMatch(/attachment; filename="tidewire-batch-/);
    const text = (await res.text()).replace(/^\uFEFF/, '');
    const rows = text.trim().split('\r\n');
    expect(rows).toHaveLength(3);
    expect(rows[1]).toContain(`'=cmd|' /C calc'!A0`);
    expect(rows[1]).toContain(`,'+1+1,`);
    expect(rows.every((r) => !/^=|,=|,\+|,@/.test(r))).toBe(true);
    expect(rows[1]).toContain(hash);
  });

  it('cancel works before signing and not after; the list shows the batches newest first', async () => {
    const a = await newBatch(2);
    const c = await call(cancelBatch, '/x', {
      method: 'POST',
      params: { id: a.batch.id },
      cookie: owner.cookie,
    });
    expect(c.json).toMatchObject({ status: 'CANCELLED', counts: { failed: 2 } });
    const b = await newBatch(2);
    await call(submitted, '/x', {
      method: 'POST',
      params: { id: b.batch.id },
      body: { txHash: randomTxHash() },
      cookie: owner.cookie,
    });
    expect(
      (
        await call(cancelBatch, '/x', {
          method: 'POST',
          params: { id: b.batch.id },
          cookie: owner.cookie,
        })
      ).status,
    ).toBe(409);
    const list = await call(batchList, '/api/v1/batches', { cookie: owner.cookie });
    const ids = list.json.data.map((x: { id: string }) => x.id);
    expect(ids.indexOf(b.batch.id)).toBeLessThan(ids.indexOf(a.batch.id));
  });

  it('another organization gets 404 for everything about my batch', async () => {
    const { batch } = await newBatch(2);
    const asOther = (route: typeof getBatch, method?: string) =>
      call(route as never, '/x', {
        method,
        params: { id: batch.id },
        cookie: other.cookie,
        ...(method === 'POST' ? { body: { txHash: randomTxHash() } } : {}),
      });
    expect((await asOther(getBatch)).status).toBe(404);
    expect((await asOther(txParams as never)).status).toBe(404);
    expect((await asOther(submitted as never, 'POST')).status).toBe(404);
    expect((await asOther(cancelBatch as never, 'POST')).status).toBe(404);
    expect((await call(batchList, '/x', { cookie: other.cookie })).json.data).toEqual([]);
  });
});
