import { isOnboarded } from '@tidewire/core';
import { createVerifiedWallet, randomAddress, randomTxHash } from '@tidewire/core/testing';
import { getAddress } from 'viem';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { POST as completeOnboarding } from '@/app/api/v1/me/onboarding/route';
import { POST as cancelPayment } from '@/app/api/v1/payments/[id]/cancel/route';
import { GET as getPayment } from '@/app/api/v1/payments/[id]/route';
import { POST as submitted } from '@/app/api/v1/payments/[id]/submitted/route';
import { POST as quote } from '@/app/api/v1/payments/quote/route';
import { GET as listPayments, POST as createPayment } from '@/app/api/v1/payments/route';
import {
  DELETE as archiveRecipient,
  PATCH as patchRecipient,
} from '@/app/api/v1/recipients/[id]/route';
import { GET as listRecipients, POST as createRecipient } from '@/app/api/v1/recipients/route';
import { registerAndSignIn } from './actors';
import type { Person } from './actors';
import { call, closeHarness, createHarness, TEST_PAYOUT_CONFIG, uuid } from './harness';
import type { Harness } from './harness';

let h: Harness;
let owner: Person;
beforeAll(async () => {
  h = createHarness();
  owner = await registerAndSignIn(h, 'BUSINESS');
  await createVerifiedWallet(h.db, owner.orgId);
});
afterAll(async () => {
  await closeHarness(h);
});

const idem = () => ({ 'idempotency-key': uuid() });
const newRecipient = async (over: Record<string, unknown> = {}) => {
  const r = await call(createRecipient, '/api/v1/recipients', {
    body: { type: 'BUSINESS', name: 'Lagos Design Co', walletAddress: randomAddress(), ...over },
    cookie: owner.cookie,
    headers: idem(),
  });
  expect(r.status).toBe(201);
  return r.json as { id: string; walletAddress: string; name: string };
};

describe('recipients API', () => {
  it('POST needs a session, an Idempotency-Key and valid input; it checksums the address', async () => {
    const body = { type: 'INDIVIDUAL', name: 'Ada Okafor', walletAddress: randomAddress() };
    expect((await call(createRecipient, '/x', { body })).status).toBe(401);
    expect((await call(createRecipient, '/x', { body, cookie: owner.cookie })).status).toBe(422);
    const bad = await call(createRecipient, '/x', {
      body: { ...body, walletAddress: '0x123' },
      cookie: owner.cookie,
      headers: idem(),
    });
    expect(bad.status).toBe(422);
    expect(bad.json.errors[0].path).toBe('walletAddress');

    const ok = await call(createRecipient, '/x', {
      body,
      cookie: owner.cookie,
      headers: idem(),
    });
    expect(ok.status).toBe(201);
    expect(ok.json).toMatchObject({
      name: 'Ada Okafor',
      walletAddress: getAddress(body.walletAddress),
      archived: false,
    });
    expect(ok.json).not.toHaveProperty('organizationId');
  });

  it('the same Idempotency-Key replays the same recipient instead of creating a second', async () => {
    const key = uuid();
    const body = { type: 'BUSINESS', name: 'Once Only Ltd', walletAddress: randomAddress() };
    const first = await call(createRecipient, '/x', {
      body,
      cookie: owner.cookie,
      headers: { 'idempotency-key': key },
    });
    const again = await call(createRecipient, '/x', {
      body,
      cookie: owner.cookie,
      headers: { 'idempotency-key': key },
    });
    expect(again.status).toBe(201);
    expect(again.headers.get('idempotency-replayed')).toBe('true');
    expect(again.json.id).toBe(first.json.id);
  });

  it('a duplicate wallet is 409; list, search, edit and archive work', async () => {
    const wallet = randomAddress();
    const r = await newRecipient({ name: 'Searchable Sam', walletAddress: wallet });
    const dup = await call(createRecipient, '/x', {
      body: { type: 'BUSINESS', name: 'Dup', walletAddress: wallet },
      cookie: owner.cookie,
      headers: idem(),
    });
    expect(dup.status).toBe(409);

    const found = await call(listRecipients, '/api/v1/recipients?q=searchable%20sam', {
      cookie: owner.cookie,
    });
    expect(found.json.data.map((x: { id: string }) => x.id)).toEqual([r.id]);

    const edited = await call(patchRecipient, '/x', {
      method: 'PATCH',
      body: { name: 'Sam Renamed' },
      params: { id: r.id },
      cookie: owner.cookie,
    });
    expect(edited.json.name).toBe('Sam Renamed');
    const sneaky = await call(patchRecipient, '/x', {
      method: 'PATCH',
      body: { name: 'x', organizationId: 'other' },
      params: { id: r.id },
      cookie: owner.cookie,
    });
    expect(sneaky.status).toBe(422);

    const gone = await call(archiveRecipient, '/x', {
      method: 'DELETE',
      params: { id: r.id },
      cookie: owner.cookie,
    });
    expect(gone.json.archived).toBe(true);
    const after = await call(listRecipients, '/api/v1/recipients?q=sam%20renamed', {
      cookie: owner.cookie,
    });
    expect(after.json.data).toEqual([]);
  });

  it("another organization's recipient is 404, and a non-member's x-org-id is 404", async () => {
    const r = await newRecipient();
    const stranger = await registerAndSignIn(h, 'BUSINESS');
    const edit = await call(patchRecipient, '/x', {
      method: 'PATCH',
      body: { name: 'Hijack' },
      params: { id: r.id },
      cookie: stranger.cookie,
    });
    expect(edit.status).toBe(404);
    const viaHeader = await call(listRecipients, '/x', {
      cookie: stranger.cookie,
      headers: { 'x-org-id': owner.orgId },
    });
    expect(viaHeader.status).toBe(404);
  });

  it('a viewer can list but not add', async () => {
    const viewer = await registerAndSignIn(h, 'BUSINESS');
    await h.db.membership.create({
      data: { organizationId: owner.orgId, userId: viewer.userId, role: 'VIEWER' },
    });
    const headers = { 'x-org-id': owner.orgId };
    expect((await call(listRecipients, '/x', { cookie: viewer.cookie, headers })).status).toBe(200);
    const add = await call(createRecipient, '/x', {
      body: { type: 'BUSINESS', name: 'Nope', walletAddress: randomAddress() },
      cookie: viewer.cookie,
      headers: { ...headers, ...idem() },
    });
    expect(add.status).toBe(403);
  });
});

describe('payments API (payouts)', () => {
  it('quote shows the live fee in units and display strings', async () => {
    const r = await newRecipient();
    const q = await call(quote, '/x', {
      body: { recipientId: r.id, amount: '1,250.50' },
      cookie: owner.cookie,
    });
    expect(q.status).toBe(200);
    // 25 bps of 1_250_500_000 = 3_126_250
    expect(q.json).toMatchObject({
      amount: { units: '1250500000', display: '1,250.50' },
      fee: { units: '3126250', display: '3.12625' },
      senderPays: { units: '1253626250', display: '1,253.62625' },
      feeBps: 25,
      recipient: { id: r.id },
    });
    const zero = await call(quote, '/x', {
      body: { recipientId: r.id, amount: '0' },
      cookie: owner.cookie,
    });
    expect(zero.status).toBe(422);
  });

  it('create → submitted → SETTLING, with the exact transaction values and a timeline; completion is not possible', async () => {
    const r = await newRecipient();
    const created = await call(createPayment, '/x', {
      body: { recipientId: r.id, amount: '10.00', description: 'Retainer' },
      cookie: owner.cookie,
      headers: idem(),
    });
    expect(created.status).toBe(201);
    const { payment, tx } = created.json;
    expect(payment).toMatchObject({
      status: 'AWAITING_FUNDING',
      direction: 'OUT',
      kind: 'PAYOUT',
      amount: { units: '10000000' },
      fee: { units: '25000' },
      net: { units: '10025000' },
      recipient: { id: r.id, name: 'Lagos Design Co' },
    });
    expect(tx).toEqual({
      ref: expect.stringMatching(/^0x[0-9a-f]{64}$/),
      chainId: 31337,
      router: TEST_PAYOUT_CONFIG.router,
      token: TEST_PAYOUT_CONFIG.token.address,
      recipient: r.walletAddress,
      amountUnits: '10000000',
      feeUnits: '25000',
      senderPaysUnits: '10025000',
    });

    const hash = randomTxHash();
    const sent = await call(submitted, '/x', {
      body: { txHash: hash },
      params: { id: payment.id },
      cookie: owner.cookie,
    });
    expect(sent.status).toBe(200);
    expect(sent.json).toMatchObject({ status: 'SETTLING', txHash: hash });
    expect(sent.json.events.map((e: { toStatus: string }) => e.toStatus)).toEqual([
      'DRAFT',
      'AWAITING_FUNDING',
      'SETTLING',
    ]);
    expect(sent.json.times.submitted).toBeTruthy();

    const detail = await call(getPayment, '/x', {
      params: { id: payment.id },
      cookie: owner.cookie,
    });
    expect(detail.json.status).toBe('SETTLING');
    const list = await call(listPayments, '/api/v1/payments?status=SETTLING', {
      cookie: owner.cookie,
    });
    expect(list.json.data.some((p: { id: string }) => p.id === payment.id)).toBe(true);

    // Reporting a bad hash, or cancelling after sending, is refused.
    const again = await call(submitted, '/x', {
      body: { txHash: randomTxHash() },
      params: { id: payment.id },
      cookie: owner.cookie,
    });
    expect(again.status).toBe(409);
    const cancel = await call(cancelPayment, '/x', {
      method: 'POST',
      params: { id: payment.id },
      cookie: owner.cookie,
    });
    expect(cancel.status).toBe(409);
  });

  it('create needs an Idempotency-Key and replays the same payment for the same key', async () => {
    const r = await newRecipient();
    const body = { recipientId: r.id, amount: '3.00' };
    expect((await call(createPayment, '/x', { body, cookie: owner.cookie })).status).toBe(422);
    const key = uuid();
    const one = await call(createPayment, '/x', {
      body,
      cookie: owner.cookie,
      headers: { 'idempotency-key': key },
    });
    const two = await call(createPayment, '/x', {
      body,
      cookie: owner.cookie,
      headers: { 'idempotency-key': key },
    });
    expect(two.json.payment.id).toBe(one.json.payment.id);
    expect(await h.db.payment.count({ where: { recipientId: r.id } })).toBe(1);
  });

  it('rejects a bad transaction id with words, and unknown or foreign payments with 404', async () => {
    const r = await newRecipient();
    const { payment } = (
      await call(createPayment, '/x', {
        body: { recipientId: r.id, amount: '1' },
        cookie: owner.cookie,
        headers: idem(),
      })
    ).json;
    const bad = await call(submitted, '/x', {
      body: { txHash: '0x12' },
      params: { id: payment.id },
      cookie: owner.cookie,
    });
    expect(bad.status).toBe(422);
    expect(bad.json.errors[0].message).toMatch(/Transaction ID/);
    const stranger = await registerAndSignIn(h, 'BUSINESS');
    expect(
      (await call(getPayment, '/x', { params: { id: payment.id }, cookie: stranger.cookie }))
        .status,
    ).toBe(404);
    expect(
      (
        await call(cancelPayment, '/x', {
          method: 'POST',
          params: { id: payment.id },
          cookie: stranger.cookie,
        })
      ).status,
    ).toBe(404);
    expect(
      (await call(getPayment, '/x', { params: { id: 'nope' }, cookie: owner.cookie })).status,
    ).toBe(404);
  });

  it('cancel works before signing and shows CANCELLED', async () => {
    const r = await newRecipient();
    const { payment } = (
      await call(createPayment, '/x', {
        body: { recipientId: r.id, amount: '2' },
        cookie: owner.cookie,
        headers: idem(),
      })
    ).json;
    const cancelled = await call(cancelPayment, '/x', {
      method: 'POST',
      params: { id: payment.id },
      cookie: owner.cookie,
    });
    expect(cancelled.status).toBe(200);
    expect(cancelled.json.status).toBe('CANCELLED');
  });

  it('is unavailable (503, with words) when the chain cannot be read', async () => {
    const { ChainUnavailableError } = await import('@/lib/chain/payout-config');
    const original = h.deps.payoutConfig;
    h.deps.payoutConfig = async () => {
      throw new ChainUnavailableError();
    };
    try {
      const r = await newRecipient();
      const res = await call(quote, '/x', {
        body: { recipientId: r.id, amount: '1' },
        cookie: owner.cookie,
      });
      expect(res.status).toBe(503);
      expect(res.json.code).toBe('chain_unavailable');
      expect(res.json.detail).toMatch(/QIE/);
    } finally {
      h.deps.payoutConfig = original;
    }
  });
});

describe('onboarding completion', () => {
  it('a new person is not onboarded; Skip records it; a linked wallet also counts', async () => {
    const p = await registerAndSignIn(h, 'BUSINESS');
    expect(await isOnboarded(h.db, p.userId)).toBe(false);
    expect(
      (await call(completeOnboarding, '/x', { method: 'POST', cookie: p.cookie })).status,
    ).toBe(200);
    expect(await isOnboarded(h.db, p.userId)).toBe(true);

    const q = await registerAndSignIn(h, 'INDIVIDUAL');
    expect(await isOnboarded(h.db, q.userId)).toBe(false);
    await createVerifiedWallet(h.db, q.orgId);
    expect(await isOnboarded(h.db, q.userId)).toBe(true);

    expect((await call(completeOnboarding, '/x', { method: 'POST' })).status).toBe(401);
  });
});
