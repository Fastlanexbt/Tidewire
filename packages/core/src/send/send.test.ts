import type { PrismaClient } from '@tidewire/db';
import { createTestDb, uid } from '@tidewire/db/testing';
import { getAddress } from 'viem';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { NotFoundError, ValidationError } from '../errors';
import { createOrgFixture, createVerifiedWallet, makeCtx, randomAddress } from '../testing';
import { ensureSendRecipient, resolveSendTarget } from './service';

/**
 * Who an Individual can send to. The fixture has the SENDER (an Individual with their own wallet) and a few other people with
 * handles; what a lookup may reveal is checked field by field.
 */

const CHAIN = 31337;
let db: PrismaClient;
beforeAll(() => {
  db = createTestDb();
});
afterAll(async () => {
  await db.$disconnect();
});

const handleOf = () => `t${Math.random().toString(36).slice(2, 10)}`;

/** An Individual: user with a handle, a personal organization and (optionally) verified wallets. */
async function person(opts: {
  name: string;
  wallets?: { address: string; receiving?: boolean }[];
  chainId?: number;
}) {
  const handle = handleOf();
  const user = await db.user.create({
    data: {
      email: `${uid('p')}@example.test`,
      name: opts.name,
      emailVerified: true,
      handle,
      country: 'NG',
    },
  });
  const org = await db.organization.create({
    data: { name: opts.name, slug: uid('ind'), accountType: 'INDIVIDUAL', country: 'NG' },
  });
  await db.membership.create({ data: { organizationId: org.id, userId: user.id, role: 'OWNER' } });
  for (const w of opts.wallets ?? []) {
    const wallet = await createVerifiedWallet(db, org.id, w.address, opts.chainId ?? CHAIN);
    if (w.receiving)
      await db.wallet.update({ where: { id: wallet.id }, data: { isReceiving: true } });
  }
  const ctx = makeCtx(
    db,
    { kind: 'user', userId: user.id, role: 'OWNER', emailVerified: true },
    org.id,
  ).ctx;
  return { user, org, handle, ctx };
}

describe('resolving a @handle', () => {
  it('returns only the display name and the primary wallet, never anything private', async () => {
    const me = await person({ name: 'Sender', wallets: [{ address: randomAddress() }] });
    const wallet = randomAddress();
    const friend = await person({
      name: 'Chidi Okafor',
      wallets: [{ address: wallet, receiving: true }],
    });
    const target = await resolveSendTarget(me.ctx, `@${friend.handle}`, CHAIN);
    expect(target).toEqual({
      kind: 'handle',
      handle: friend.handle,
      displayName: 'Chidi Okafor',
      address: getAddress(wallet),
    });
    // The whole answer: no email, country, ids, other wallets.
    expect(Object.keys(target).sort()).toEqual(['address', 'displayName', 'handle', 'kind']);
    expect(JSON.stringify(target)).not.toContain(friend.user.email);
  });

  it('works with or without the @ and in any case', async () => {
    const me = await person({ name: 'Sender', wallets: [{ address: randomAddress() }] });
    const friend = await person({
      name: 'Ada',
      wallets: [{ address: randomAddress(), receiving: true }],
    });
    for (const typed of [
      friend.handle,
      `@${friend.handle}`,
      `  @${friend.handle.toUpperCase()} `,
    ]) {
      expect((await resolveSendTarget(me.ctx, typed, CHAIN)).kind, typed).toBe('handle');
    }
  });

  it('prefers the receiving wallet, then the oldest verified one; ignores unverified wallets and other chains', async () => {
    const me = await person({ name: 'Sender', wallets: [{ address: randomAddress() }] });
    const first = randomAddress();
    const receiving = randomAddress();
    const friend = await person({
      name: 'Wanjiru',
      wallets: [{ address: first }, { address: receiving, receiving: true }],
    });
    expect((await resolveSendTarget(me.ctx, friend.handle, CHAIN)).address).toBe(
      getAddress(receiving),
    );
    await db.wallet.updateMany({ where: { address: receiving }, data: { isReceiving: false } });
    expect((await resolveSendTarget(me.ctx, friend.handle, CHAIN)).address).toBe(getAddress(first));
    await db.wallet.updateMany({ where: { address: first }, data: { verifiedAt: null } });
    await expect(resolveSendTarget(me.ctx, friend.handle, CHAIN)).resolves.toMatchObject({
      address: getAddress(receiving),
    });
    await db.wallet.updateMany({ where: { address: receiving }, data: { chainId: 1990 } });
    await expect(resolveSendTarget(me.ctx, friend.handle, CHAIN)).rejects.toThrow(
      /has not connected a wallet/,
    );
  });

  it('an unknown handle is "not found", with a plain message', async () => {
    const me = await person({ name: 'Sender', wallets: [{ address: randomAddress() }] });
    const err = await resolveSendTarget(me.ctx, '@nobody_here_xyz', CHAIN).catch((e) => e);
    expect(err).toBeInstanceOf(NotFoundError);
    expect(err.message).toBe('No one has the handle @nobody_here_xyz');
  });

  it('someone with no wallet yet cannot be paid, and the message says why', async () => {
    const me = await person({ name: 'Sender', wallets: [{ address: randomAddress() }] });
    const friend = await person({ name: 'No Wallet' });
    const err = await resolveSendTarget(me.ctx, friend.handle, CHAIN).catch((e) => e);
    expect(err).toBeInstanceOf(ValidationError);
    expect(err.message).toBe(
      `@${friend.handle} has not connected a wallet yet, so they cannot receive a payment.`,
    );
  });

  it('refuses your own @handle and a handle whose primary wallet is also yours', async () => {
    const own = randomAddress();
    const me = await person({ name: 'Sender', wallets: [{ address: own, receiving: true }] });
    await expect(resolveSendTarget(me.ctx, `@${me.handle}`, CHAIN)).rejects.toThrow(
      /your own @handle/,
    );
    const twin = await person({ name: 'Twin', wallets: [{ address: own, receiving: true }] });
    await expect(resolveSendTarget(me.ctx, twin.handle, CHAIN)).rejects.toThrow(/one of your own/);
  });

  it('rejects text that is neither a handle nor an address, and reserved handles', async () => {
    const me = await person({ name: 'Sender', wallets: [{ address: randomAddress() }] });
    for (const bad of ['ab', 'has space', 'x'.repeat(30), 'emoji😀', '@@double']) {
      const err = await resolveSendTarget(me.ctx, bad, CHAIN).catch((e) => e);
      expect(err, bad).toBeInstanceOf(ValidationError);
    }
    await expect(resolveSendTarget(me.ctx, '@admin', CHAIN)).rejects.toThrow(/reserved/);
  });
});

describe('resolving a wallet address', () => {
  it('accepts any valid address in any case and returns its checksum form', async () => {
    const me = await person({ name: 'Sender', wallets: [{ address: randomAddress() }] });
    const address = randomAddress();
    const target = await resolveSendTarget(
      me.ctx,
      address.toUpperCase().replace('0X', '0x'),
      CHAIN,
    );
    expect(target).toEqual({ kind: 'address', address: getAddress(address) });
  });

  it('rejects a malformed address (too short, bad characters, wrong prefix)', async () => {
    const me = await person({ name: 'Sender', wallets: [{ address: randomAddress() }] });
    for (const bad of ['0x123', `0x${'z'.repeat(40)}`, `0x${'a'.repeat(41)}`]) {
      const err = await resolveSendTarget(me.ctx, bad, CHAIN).catch((e) => e);
      expect(err, bad).toBeInstanceOf(ValidationError);
      expect(err.message).toMatch(/not a valid wallet address/);
    }
  });

  it('blocks sending to one of your own wallets', async () => {
    const own = randomAddress();
    const me = await person({
      name: 'Sender',
      wallets: [{ address: own }, { address: randomAddress() }],
    });
    const err = await resolveSendTarget(me.ctx, own, CHAIN).catch((e) => e);
    expect(err).toBeInstanceOf(ValidationError);
    expect(err.message).toMatch(/one of your own wallets/);
    // Another person's wallet is fine.
    const other = await person({ name: 'Other', wallets: [{ address: randomAddress() }] });
    expect((await resolveSendTarget(other.ctx, own, CHAIN)).kind).toBe('address');
  });
});

describe('ensureSendRecipient', () => {
  it('creates a Recipient named after the person, once: asking twice returns the same row', async () => {
    const me = await person({ name: 'Sender', wallets: [{ address: randomAddress() }] });
    const friend = await person({
      name: 'Chidi Okafor',
      wallets: [{ address: randomAddress(), receiving: true }],
    });
    const target = await resolveSendTarget(me.ctx, friend.handle, CHAIN);
    const first = await ensureSendRecipient(me.ctx, CHAIN, target);
    expect(first.name).toBe(`Chidi Okafor (@${friend.handle})`);
    expect(first.walletAddress).toBe(target.address);
    expect(first.organizationId).toBe(me.org.id);
    const again = await ensureSendRecipient(me.ctx, CHAIN, target);
    expect(again.id).toBe(first.id);
    expect(await db.recipient.count({ where: { organizationId: me.org.id } })).toBe(1);
  });

  it('names a bare address "Wallet 0x1234…abcd" and brings an archived recipient back', async () => {
    const me = await person({ name: 'Sender', wallets: [{ address: randomAddress() }] });
    const target = await resolveSendTarget(me.ctx, randomAddress(), CHAIN);
    const row = await ensureSendRecipient(me.ctx, CHAIN, target);
    expect(row.name).toMatch(/^Wallet 0x[0-9a-fA-F]{4}…[0-9a-fA-F]{4}$/);
    await db.recipient.update({ where: { id: row.id }, data: { archivedAt: new Date() } });
    const restored = await ensureSendRecipient(me.ctx, CHAIN, target);
    expect(restored.id).toBe(row.id);
    expect(restored.archivedAt).toBeNull();
  });

  it('two simultaneous requests for the same new target end with one Recipient', async () => {
    const me = await person({ name: 'Sender', wallets: [{ address: randomAddress() }] });
    const target = await resolveSendTarget(me.ctx, randomAddress(), CHAIN);
    const [a, b] = await Promise.all([
      ensureSendRecipient(me.ctx, CHAIN, target),
      ensureSendRecipient(me.ctx, CHAIN, target),
    ]);
    expect(a.id).toBe(b.id);
    expect(await db.recipient.count({ where: { organizationId: me.org.id } })).toBe(1);
  });

  it('is private to the account: another person never sees or reuses it', async () => {
    const me = await person({ name: 'Sender', wallets: [{ address: randomAddress() }] });
    const you = await person({ name: 'You', wallets: [{ address: randomAddress() }] });
    const address = randomAddress();
    const mine = await ensureSendRecipient(me.ctx, CHAIN, {
      kind: 'address',
      address: getAddress(address),
    });
    const yours = await ensureSendRecipient(you.ctx, CHAIN, {
      kind: 'address',
      address: getAddress(address),
    });
    expect(yours.id).not.toBe(mine.id);
    expect(yours.organizationId).toBe(you.org.id);
  });
});

describe('who may look people up', () => {
  it('needs the payouts permission: a viewer-only member cannot resolve', async () => {
    const fixture = await createOrgFixture(db, { members: { viewer: 'VIEWER' } });
    const ctx = makeCtx(
      db,
      {
        kind: 'user',
        userId: fixture.userIds.viewer as string,
        role: 'VIEWER',
        emailVerified: true,
      },
      fixture.orgId,
    ).ctx;
    await expect(resolveSendTarget(ctx, randomAddress(), CHAIN)).rejects.toThrow();
  });
});
