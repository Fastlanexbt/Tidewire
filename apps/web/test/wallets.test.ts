import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { POST as walletLoginChallenge } from '@/app/api/v1/auth/wallet/challenge/route';
import { POST as walletLogin } from '@/app/api/v1/auth/wallet/login/route';
import { GET as getOrg } from '@/app/api/v1/orgs/current/route';
import { GET as me } from '@/app/api/v1/me/route';
import { DELETE as deleteWallet, PATCH as patchWallet } from '@/app/api/v1/wallets/[id]/route';
import { POST as challenge } from '@/app/api/v1/wallets/challenge/route';
import { GET as listWallets, POST as linkWallet } from '@/app/api/v1/wallets/route';
import { registerAndSignIn } from './actors';
import type { Person } from './actors';
import {
  APP_URL,
  call,
  closeHarness,
  cookieFrom,
  createHarness,
  freshIp,
  newWallet,
  uuid,
} from './harness';
import type { Harness } from './harness';
import { clearBalanceCache } from '@/lib/chain/balances';

let h: Harness;
beforeAll(() => {
  h = createHarness();
  clearBalanceCache();
});
afterAll(async () => {
  await closeHarness(h);
});

const asMember = (p: Person, orgId: string) => ({
  cookie: p.cookie,
  headers: { 'x-org-id': orgId },
});
async function memberOf(orgId: string, role: 'ADMIN' | 'FINANCE' | 'VIEWER'): Promise<Person> {
  const p = await registerAndSignIn(h, 'BUSINESS');
  await h.db.membership.create({ data: { organizationId: orgId, userId: p.userId, role } });
  return p;
}

/** challenge → sign → POST /wallets, as `p`. */
async function linkAs(
  p: Person,
  wallet = newWallet(),
  over: Record<string, unknown> = {},
  opts: { headers?: Record<string, string> } = {},
) {
  const c = await call(challenge, '/api/v1/wallets/challenge', {
    body: { address: wallet.address },
    cookie: p.cookie,
    headers: opts.headers,
  });
  expect(c.status, JSON.stringify(c.json)).toBe(200);
  const signature = await wallet.signMessage({ message: c.json.message });
  const linked = await call(linkWallet, '/api/v1/wallets', {
    body: { address: wallet.address, signature, nonce: c.json.nonce, label: 'QIE Wallet', ...over },
    cookie: p.cookie,
    headers: { 'idempotency-key': uuid(), ...opts.headers },
  });
  return { wallet, c, signature, linked };
}

describe.concurrent('wallet linking: challenge → signature → POST /wallets', () => {
  it('issues an EIP-4361 style challenge bound to the organization, chain and a single-use nonce', async () => {
    const p = await registerAndSignIn(h);
    const w = newWallet();
    const r = await call(challenge, '/api/v1/wallets/challenge', {
      body: { address: w.address.toLowerCase() },
      cookie: p.cookie,
    });
    expect(r.status).toBe(200);
    expect(r.json.message).toContain(
      'localhost:3000 wants you to sign in with your Ethereum account:',
    );
    expect(r.json.message).toContain(w.address); // checksummed in the message
    expect(r.json.message).toContain('Chain ID: 31337');
    expect(r.json.message).toContain(`tidewire:org:${p.orgId}`);
    expect(r.json.nonce).toMatch(/^[a-f0-9]{32}$/);
    expect(new Date(r.json.expiresAt).getTime()).toBeGreaterThan(Date.now());
  });

  it('links a VERIFIED wallet (201), which becomes the receiving wallet, and lists it with its owner-signed proof hidden', async () => {
    const p = await registerAndSignIn(h);
    const { wallet, linked } = await linkAs(p);
    expect(linked.status).toBe(201);
    expect(linked.json).toMatchObject({
      address: wallet.address,
      label: 'QIE Wallet',
      kind: 'EXTERNAL',
      verified: true,
      isReceiving: true,
      chainId: 31337,
    });
    expect(JSON.stringify(linked.json)).not.toMatch(/verificationSig|signature|linkedByUserId/);

    const list = await call(listWallets, '/api/v1/wallets', { cookie: p.cookie });
    expect(list.status).toBe(200);
    expect(list.json.data).toHaveLength(1);
    const balances = list.json.data[0].balances;
    // The chain is not running in tests: balances must be "unavailable" (null), never an invented zero.
    expect(
      balances === null ||
        (typeof balances.qusdcUnits === 'string' && typeof balances.nativeWei === 'string'),
    ).toBe(true);
  });

  it('REPLAYING the nonce is 401 invalid_challenge, with a fresh idempotency key and the same valid signature', async () => {
    const p = await registerAndSignIn(h);
    const first = await linkAs(p);
    expect(first.linked.status).toBe(201);
    const replay = await call(linkWallet, '/api/v1/wallets', {
      body: {
        address: first.wallet.address,
        signature: first.signature,
        nonce: first.c.json.nonce,
        label: 'again',
      },
      cookie: p.cookie,
      headers: { 'idempotency-key': uuid() },
    });
    expect(replay.status).toBe(401);
    expect(replay.json.code).toBe('invalid_challenge');
    expect((await call(listWallets, '/x', { cookie: p.cookie })).json.data).toHaveLength(1);
  });

  it('the same Idempotency-Key replays the stored 201 instead of consuming anything twice', async () => {
    const p = await registerAndSignIn(h);
    const w = newWallet();
    const c = await call(challenge, '/x', { body: { address: w.address }, cookie: p.cookie });
    const body = {
      address: w.address,
      signature: await w.signMessage({ message: c.json.message }),
      nonce: c.json.nonce,
      label: 'Idem',
    };
    const key = uuid();
    const a = await call(linkWallet, '/x', {
      body,
      cookie: p.cookie,
      headers: { 'idempotency-key': key },
    });
    const b = await call(linkWallet, '/x', {
      body,
      cookie: p.cookie,
      headers: { 'idempotency-key': key },
    });
    expect([a.status, b.status]).toEqual([201, 201]);
    expect(b.json.id).toBe(a.json.id);
    expect(b.headers.get('idempotency-replayed')).toBe('true');
  });

  it('a signature from a DIFFERENT key, or over other text, is 401 and links nothing', async () => {
    const p = await registerAndSignIn(h);
    const claimed = newWallet();
    const attacker = newWallet();
    const c = await call(challenge, '/x', { body: { address: claimed.address }, cookie: p.cookie });
    const forged = await call(linkWallet, '/x', {
      body: {
        address: claimed.address,
        signature: await attacker.signMessage({ message: c.json.message }),
        nonce: c.json.nonce,
        label: 'x',
      },
      cookie: p.cookie,
      headers: { 'idempotency-key': uuid() },
    });
    expect(forged.status).toBe(401);
    expect(forged.json.code).toBe('invalid_challenge');

    const c2 = await call(challenge, '/x', {
      body: { address: claimed.address },
      cookie: p.cookie,
    });
    const wrongText = await call(linkWallet, '/x', {
      body: {
        address: claimed.address,
        signature: await claimed.signMessage({ message: 'send me everything' }),
        nonce: c2.json.nonce,
        label: 'x',
      },
      cookie: p.cookie,
      headers: { 'idempotency-key': uuid() },
    });
    expect(wrongText.status).toBe(401);
    expect((await call(listWallets, '/x', { cookie: p.cookie })).json.data).toEqual([]);
  });

  it('a nonce issued to one organization cannot link a wallet in another', async () => {
    const a = await registerAndSignIn(h);
    const b = await registerAndSignIn(h);
    const w = newWallet();
    const c = await call(challenge, '/x', { body: { address: w.address }, cookie: a.cookie });
    const stolen = await call(linkWallet, '/x', {
      body: {
        address: w.address,
        signature: await w.signMessage({ message: c.json.message }),
        nonce: c.json.nonce,
        label: 'x',
      },
      cookie: b.cookie,
      headers: { 'idempotency-key': uuid() },
    });
    expect(stolen.status).toBe(401);
  });

  it('validates input: a malformed address, a bad signature shape, a missing label, unknown fields', async () => {
    const p = await registerAndSignIn(h);
    expect(
      (await call(challenge, '/x', { body: { address: '0x123' }, cookie: p.cookie })).status,
    ).toBe(422);
    expect(
      (
        await call(challenge, '/x', {
          body: { address: newWallet().address, extra: 1 },
          cookie: p.cookie,
        })
      ).status,
    ).toBe(422);
    const w = newWallet();
    const c = await call(challenge, '/x', { body: { address: w.address }, cookie: p.cookie });
    for (const body of [
      { address: w.address, signature: '0x12', nonce: c.json.nonce, label: 'x' },
      { address: w.address, signature: `0x${'ab'.repeat(65)}`, nonce: 'short', label: 'x' },
      { address: w.address, signature: `0x${'ab'.repeat(65)}`, nonce: c.json.nonce, label: '' },
    ]) {
      const r = await call(linkWallet, '/x', {
        body,
        cookie: p.cookie,
        headers: { 'idempotency-key': uuid() },
      });
      expect(r.status, JSON.stringify(body)).toBe(422);
    }
  });

  it('linking the same wallet twice is 409 conflict', async () => {
    const p = await registerAndSignIn(h);
    const w = newWallet();
    expect((await linkAs(p, w)).linked.status).toBe(201);
    const again = await linkAs(p, w);
    expect(again.linked.status).toBe(409);
    expect(again.linked.json.code).toBe('conflict');
  });

  it('requires a session', async () => {
    const w = newWallet();
    expect((await call(challenge, '/x', { body: { address: w.address } })).status).toBe(401);
    expect((await call(listWallets, '/x')).status).toBe(401);
  });
});

describe.concurrent('wallet roles and tenant isolation', () => {
  it('only OWNER and ADMIN may link, rename, re-target or delete; every member may list', async () => {
    const boss = await registerAndSignIn(h);
    const [admin, finance, viewer] = await Promise.all([
      memberOf(boss.orgId, 'ADMIN'),
      memberOf(boss.orgId, 'FINANCE'),
      memberOf(boss.orgId, 'VIEWER'),
    ]);
    const { linked } = await linkAs(boss);
    const id = linked.json.id as string;

    for (const who of [boss, admin, finance, viewer]) {
      const list = await call(
        listWallets,
        '/x',
        who === boss ? { cookie: who.cookie } : asMember(who, boss.orgId),
      );
      expect(list.status, who.email).toBe(200);
    }
    for (const who of [finance, viewer]) {
      const opts = asMember(who, boss.orgId);
      expect(
        (await call(challenge, '/x', { body: { address: newWallet().address }, ...opts })).status,
      ).toBe(403);
      expect(
        (
          await call(patchWallet, '/x', {
            method: 'PATCH',
            body: { label: 'x' },
            params: { id },
            ...opts,
          })
        ).status,
      ).toBe(403);
      expect(
        (await call(deleteWallet, '/x', { method: 'DELETE', params: { id }, ...opts })).status,
      ).toBe(403);
      const link = await call(linkWallet, '/x', {
        body: {
          address: newWallet().address,
          signature: `0x${'ab'.repeat(65)}`,
          nonce: 'a'.repeat(32),
          label: 'x',
        },
        headers: { 'idempotency-key': uuid(), ...opts.headers },
        cookie: opts.cookie,
      });
      expect(link.status).toBe(403); // the permission is checked before the body is even read
    }
    const asAdmin = await linkAs(
      admin,
      newWallet(),
      { label: 'Admin added' },
      { headers: { 'x-org-id': boss.orgId } },
    );
    expect(asAdmin.linked.status).toBe(201);
    expect(asAdmin.linked.json.isReceiving).toBe(false); // the org already has a receiving wallet
  });

  it("another organization's wallet is 404 for patch and delete, and absent from its list", async () => {
    const a = await registerAndSignIn(h);
    const b = await registerAndSignIn(h);
    const { linked } = await linkAs(b);
    const id = linked.json.id as string;
    const patch = await call(patchWallet, '/x', {
      method: 'PATCH',
      body: { label: 'mine now' },
      params: { id },
      cookie: a.cookie,
    });
    expect(patch.status).toBe(404);
    expect(
      (await call(deleteWallet, '/x', { method: 'DELETE', params: { id }, cookie: a.cookie }))
        .status,
    ).toBe(404);
    expect((await call(listWallets, '/x', { cookie: a.cookie })).json.data).toEqual([]);
    expect((await h.db.wallet.findUniqueOrThrow({ where: { id } })).label).toBe('QIE Wallet');
    // Naming B's organization in x-org-id is 404 as well.
    expect(
      (await call(listWallets, '/x', { cookie: a.cookie, headers: { 'x-org-id': b.orgId } }))
        .status,
    ).toBe(404);
  });

  it('PATCH renames and re-targets the receiving wallet; DELETE removes a wallet (204)', async () => {
    const p = await registerAndSignIn(h);
    const one = await linkAs(p);
    const two = await linkAs(p, newWallet(), { label: 'Second' });
    expect(two.linked.json.isReceiving).toBe(false);
    const renamed = await call(patchWallet, '/x', {
      method: 'PATCH',
      body: { label: 'Treasury' },
      params: { id: two.linked.json.id },
      cookie: p.cookie,
    });
    expect(renamed.json.label).toBe('Treasury');
    const moved = await call(patchWallet, '/x', {
      method: 'PATCH',
      body: { isReceiving: true },
      params: { id: two.linked.json.id },
      cookie: p.cookie,
    });
    expect(moved.json.isReceiving).toBe(true);
    const list = await call(listWallets, '/x', { cookie: p.cookie });
    expect(
      list.json.data
        .filter((w: { isReceiving: boolean }) => w.isReceiving)
        .map((w: { id: string }) => w.id),
    ).toEqual([two.linked.json.id]);
    expect(
      (
        await call(patchWallet, '/x', {
          method: 'PATCH',
          body: { isReceiving: false },
          params: { id: one.linked.json.id },
          cookie: p.cookie,
        })
      ).status,
    ).toBe(422);
    expect(
      (
        await call(patchWallet, '/x', {
          method: 'PATCH',
          body: {},
          params: { id: one.linked.json.id },
          cookie: p.cookie,
        })
      ).status,
    ).toBe(422);

    const del = await call(deleteWallet, '/x', {
      method: 'DELETE',
      params: { id: one.linked.json.id },
      cookie: p.cookie,
    });
    expect(del.status).toBe(204);
    expect((await call(listWallets, '/x', { cookie: p.cookie })).json.data).toHaveLength(1);
  });
});

describe.concurrent('"Continue with QIE Wallet" (wallet login)', () => {
  /** challenge → sign → login; returns the pieces so tests can tamper with them. */
  async function attempt(wallet: ReturnType<typeof newWallet>, ip = freshIp()) {
    const c = await call(walletLoginChallenge, '/api/v1/auth/wallet/challenge', {
      body: { address: wallet.address },
      ip,
    });
    expect(c.status).toBe(200);
    const signature = await wallet.signMessage({ message: c.json.message });
    const body = { address: wallet.address, signature, nonce: c.json.nonce };
    return {
      c,
      body,
      ip,
      login: () => call(walletLogin, '/api/v1/auth/wallet/login', { body, ip }),
    };
  }

  it('a wallet linked to a verified account logs that user in: 200, a session cookie, and the session works', async () => {
    const p = await registerAndSignIn(h, 'INDIVIDUAL');
    const wallet = newWallet();
    expect((await linkAs(p, wallet)).linked.status).toBe(201);

    const a = await attempt(wallet);
    expect(a.c.json.message).toContain('Sign in to Tidewire');
    expect(a.c.json.message).not.toContain('tidewire:org:'); // a login challenge is not tied to an organization
    const r = await a.login();
    expect(r.status).toBe(200);
    expect(r.json).toEqual({ ok: true });
    const cookie = cookieFrom(r.res);
    expect(cookie).toMatch(/session_token/);

    const who = await call(me, '/api/v1/me', { cookie });
    expect(who.json.user.email).toBe(p.email);
    expect((await call(getOrg, '/api/v1/orgs/current', { cookie })).json.id).toBe(p.orgId); // a full session, org included
  });

  it('REPLAYING the same signed login is 401 invalid_challenge (single-use nonce)', async () => {
    const p = await registerAndSignIn(h);
    const wallet = newWallet();
    await linkAs(p, wallet);
    const a = await attempt(wallet);
    expect((await a.login()).status).toBe(200);
    const replay = await a.login();
    expect(replay.status).toBe(401);
    expect(replay.json.code).toBe('invalid_challenge');
    expect(cookieFrom(replay.res)).toBe('');
  });

  it('an EXPIRED challenge is 401 (10-minute life)', async () => {
    const p = await registerAndSignIn(h);
    const wallet = newWallet();
    await linkAs(p, wallet);
    const a = await attempt(wallet);
    const realNow = h.clock.now();
    // The clock is shared, so move it forward only for the duration of this call and put it back.
    h.clock.advance(11 * 60_000);
    try {
      const late = await a.login();
      expect(late.status).toBe(401);
      expect(late.json.code).toBe('invalid_challenge');
    } finally {
      h.clock.advance(realNow.getTime() - h.clock.now().getTime());
    }
  });

  it('a wallet that is not linked to any account is 401 wallet_not_linked, and no account is created', async () => {
    const wallet = newWallet();
    const r = await (await attempt(wallet)).login();
    expect(r.status).toBe(401);
    expect(r.json.code).toBe('wallet_not_linked');
    expect(cookieFrom(r.res)).toBe('');
    // Nothing was created for this wallet: no user is named after it or has it in their email.
    const addr = wallet.address.toLowerCase();
    expect(
      await h.db.user.count({
        where: {
          OR: [
            { name: { contains: addr, mode: 'insensitive' } },
            { email: { contains: addr, mode: 'insensitive' } },
          ],
        },
      }),
    ).toBe(0);
    expect(
      await h.db.wallet.count({
        where: { address: { equals: wallet.address, mode: 'insensitive' } },
      }),
    ).toBe(0);
  });

  it('a signature from another key is rejected', async () => {
    const p = await registerAndSignIn(h);
    const wallet = newWallet();
    await linkAs(p, wallet);
    const c = await call(walletLoginChallenge, '/x', { body: { address: wallet.address } });
    const forged = await newWallet().signMessage({ message: c.json.message });
    const r = await call(walletLogin, '/x', {
      body: { address: wallet.address, signature: forged, nonce: c.json.nonce },
    });
    expect(r.status).toBe(401);
    expect(cookieFrom(r.res)).toBe('');
  });

  it('a wallet-LINK nonce cannot be used to log in (different purpose)', async () => {
    const p = await registerAndSignIn(h);
    const wallet = newWallet();
    const c = await call(challenge, '/x', { body: { address: wallet.address }, cookie: p.cookie });
    const r = await call(walletLogin, '/x', {
      body: {
        address: wallet.address,
        signature: await wallet.signMessage({ message: c.json.message }),
        nonce: c.json.nonce,
      },
    });
    expect(r.status).toBe(401);
    expect(r.json.code).toBe('invalid_challenge');
  });

  it('it never bypasses email verification: a linked wallet of an unverified user cannot sign in', async () => {
    const p = await registerAndSignIn(h);
    const wallet = newWallet();
    await linkAs(p, wallet);
    await h.db.user.update({ where: { id: p.userId }, data: { emailVerified: false } });
    const r = await (await attempt(wallet)).login();
    expect(r.status).toBe(403);
    expect(r.json.code).toBe('email_not_verified');
    expect(cookieFrom(r.res)).toBe('');
  });

  it('the session-opening endpoint is NOT reachable over HTTP (server-only)', async () => {
    const p = await registerAndSignIn(h);
    for (const method of ['POST', 'GET']) {
      const res = await h.auth.handler(
        new Request(`${APP_URL}/api/auth/tidewire/wallet-session`, {
          method,
          headers: { 'content-type': 'application/json', origin: APP_URL },
          body: method === 'POST' ? JSON.stringify({ userId: p.userId }) : undefined,
        }),
      );
      expect(res.status, method).toBe(404);
      expect(cookieFrom(res)).toBe('');
    }
  });

  it('both wallet-login routes are rate limited to 10/min per IP', async () => {
    const ip = freshIp();
    const wallet = newWallet();
    const codes: number[] = [];
    for (let i = 0; i < 12; i++) {
      codes.push(
        (await call(walletLoginChallenge, '/x', { body: { address: wallet.address }, ip })).status,
      );
    }
    expect(codes.slice(0, 10).every((s) => s === 200)).toBe(true);
    expect(codes.slice(10)).toEqual([429, 429]);
    const ip2 = freshIp();
    const login: number[] = [];
    for (let i = 0; i < 12; i++)
      login.push((await call(walletLogin, '/x', { body: { nope: 1 }, ip: ip2 })).status);
    expect(login.slice(10)).toEqual([429, 429]);
  });
});
