import { createVerifiedWallet, randomAddress } from '@tidewire/core/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GET as history } from '@/app/api/v1/history/route';
import { GET as resolveHandle } from '@/app/api/v1/handles/[handle]/resolve/route';
import { POST as createPayment } from '@/app/api/v1/payments/route';
import { POST as quote } from '@/app/api/v1/payments/quote/route';
import { POST as sendRecipient } from '@/app/api/v1/send/recipient/route';
import { registerAndSignIn } from './actors';
import type { Person } from './actors';
import { call, closeHarness, createHarness, uuid } from './harness';
import type { Harness } from './harness';

/** The Send page's server side: resolve a @handle or address, then the EXISTING payout endpoints, then History. */

let h: Harness;
let me: Person;
let friend: Person;
let friendHandle: string;
let friendWallet: string;
let noWalletHandle: string;
let myWallet: string;
beforeAll(async () => {
  h = createHarness();
  const noWallet = await registerAndSignIn(h, 'INDIVIDUAL');
  [me, friend] = await Promise.all([
    registerAndSignIn(h, 'INDIVIDUAL'),
    registerAndSignIn(h, 'INDIVIDUAL'),
  ]);
  myWallet = randomAddress();
  friendWallet = randomAddress();
  await createVerifiedWallet(h.db, me.orgId, myWallet, 31337);
  await createVerifiedWallet(h.db, friend.orgId, friendWallet, 31337);
  const handleOf = async (p: Person) =>
    (await h.db.user.findUniqueOrThrow({ where: { id: p.userId } })).handle as string;
  friendHandle = await handleOf(friend);
  noWalletHandle = await handleOf(noWallet);
});
afterAll(async () => {
  await closeHarness(h);
});

const idem = () => ({ 'idempotency-key': uuid() });

describe('GET /api/v1/handles/{handle}/resolve', () => {
  it('needs a session', async () => {
    expect(
      (
        await call(resolveHandle, `/api/v1/handles/${friendHandle}/resolve`, {
          params: { handle: friendHandle },
        })
      ).status,
    ).toBe(401);
  });

  it('answers with the display name and wallet only', async () => {
    const r = await call(resolveHandle, `/api/v1/handles/${friendHandle}/resolve`, {
      cookie: me.cookie,
      params: { handle: friendHandle },
    });
    expect(r.status).toBe(200);
    expect(Object.keys(r.json).sort()).toEqual(['displayName', 'handle', 'walletAddress']);
    expect(r.json.handle).toBe(friendHandle);
    expect(r.json.displayName).toBe('Pat Person');
    expect(r.json.walletAddress.toLowerCase()).toBe(friendWallet.toLowerCase());
    expect(JSON.stringify(r.json)).not.toContain(friend.email);
  });

  it('404 for an unknown handle, 422 for no wallet yet and for your own handle', async () => {
    const unknown = await call(resolveHandle, '/api/v1/handles/nobody_zz/resolve', {
      cookie: me.cookie,
      params: { handle: 'nobody_zz' },
    });
    expect(unknown.status).toBe(404);
    expect(unknown.json.detail ?? unknown.json.title).toMatch(/No one has the handle @nobody_zz/);
    const none = await call(resolveHandle, `/api/v1/handles/${noWalletHandle}/resolve`, {
      cookie: me.cookie,
      params: { handle: noWalletHandle },
    });
    expect(none.status).toBe(422);
    const ownHandle = (await h.db.user.findUniqueOrThrow({ where: { id: me.userId } }))
      .handle as string;
    const own = await call(resolveHandle, `/api/v1/handles/${ownHandle}/resolve`, {
      cookie: me.cookie,
      params: { handle: ownHandle },
    });
    expect(own.status).toBe(422);
  });
});

describe('POST /api/v1/send/recipient, then the existing payout endpoints', () => {
  it('turns a @handle into a Recipient and pays it through quote → create, then it is in History under Sent', async () => {
    const r = await call(sendRecipient, '/api/v1/send/recipient', {
      cookie: me.cookie,
      body: { to: `@${friendHandle}` },
    });
    expect(r.status).toBe(200);
    expect(r.json.target).toEqual({
      kind: 'handle',
      handle: friendHandle,
      displayName: 'Pat Person',
    });
    const recipientId = r.json.recipient.id as string;
    expect(r.json.recipient.walletAddress.toLowerCase()).toBe(friendWallet.toLowerCase());

    const q = await call(quote, '/api/v1/payments/quote', {
      cookie: me.cookie,
      body: { recipientId, amount: '12.50' },
    });
    expect(q.status).toBe(200);
    expect(q.json.amount.units).toBe('12500000');
    expect(q.json.fee.units).toBe('31250'); // 25 bps of 12.50, rounded down: the router's formula

    const created = await call(createPayment, '/api/v1/payments', {
      cookie: me.cookie,
      headers: idem(),
      body: { recipientId, amount: '12.50', description: 'Dinner' },
    });
    expect(created.status).toBe(201);
    expect(created.json.payment.status).toBe('AWAITING_FUNDING');
    expect(created.json.tx.recipient.toLowerCase()).toBe(friendWallet.toLowerCase());
    expect(created.json.tx.senderPaysUnits).toBe('12531250');

    const sent = await call(history, '/api/v1/history?filter=sent', { cookie: me.cookie });
    expect(sent.json.data).toHaveLength(1);
    expect(sent.json.data[0]).toMatchObject({
      type: 'SENT',
      status: 'AWAITING_FUNDING',
      detail: 'Dinner',
    });
    expect(sent.json.data[0].counterparty.name).toBe(`Pat Person (@${friendHandle})`);
  });

  it('the same target twice gives the same Recipient', async () => {
    const a = await call(sendRecipient, '/api/v1/send/recipient', {
      cookie: me.cookie,
      body: { to: friendHandle },
    });
    const b = await call(sendRecipient, '/api/v1/send/recipient', {
      cookie: me.cookie,
      body: { to: `@${friendHandle.toUpperCase()}` },
    });
    expect(a.json.recipient.id).toBe(b.json.recipient.id);
  });

  it('accepts a wallet address, and blocks your own wallet', async () => {
    const someone = randomAddress();
    const ok = await call(sendRecipient, '/api/v1/send/recipient', {
      cookie: me.cookie,
      body: { to: someone },
    });
    expect(ok.status).toBe(200);
    expect(ok.json.target).toEqual({ kind: 'address' });
    expect(ok.json.recipient.name).toMatch(/^Wallet 0x/);
    const own = await call(sendRecipient, '/api/v1/send/recipient', {
      cookie: me.cookie,
      body: { to: myWallet },
    });
    expect(own.status).toBe(422);
    expect(own.json.detail ?? own.json.title).toMatch(/one of your own wallets/);
  });

  it('rejects bad input with a message: malformed address, empty, unknown fields', async () => {
    for (const body of [{ to: '0x12' }, { to: '' }, { to: 'a' }, { to: friendHandle, extra: 1 }]) {
      const r = await call(sendRecipient, '/api/v1/send/recipient', { cookie: me.cookie, body });
      expect(r.status, JSON.stringify(body)).toBe(422);
    }
    expect(
      (await call(sendRecipient, '/api/v1/send/recipient', { body: { to: friendHandle } })).status,
    ).toBe(401);
  });

  it('one person cannot reuse another person’s Recipient or see their payments', async () => {
    const theirs = await call(sendRecipient, '/api/v1/send/recipient', {
      cookie: friend.cookie,
      body: { to: myWallet },
    });
    expect(theirs.status).toBe(200);
    const mine = await call(sendRecipient, '/api/v1/send/recipient', {
      cookie: me.cookie,
      body: { to: friendHandle },
    });
    expect(theirs.json.recipient.id).not.toBe(mine.json.recipient.id);
    const theirHistory = await call(history, '/api/v1/history?filter=sent', {
      cookie: friend.cookie,
    });
    expect(theirHistory.json.data).toHaveLength(0);
  });
});
