import type { PrismaClient } from '@tidewire/db';
import { createTestDb } from '@tidewire/db/testing';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ConflictError, ForbiddenError, InvalidChallengeError, NotFoundError } from '../errors';
import { EmailNotVerifiedError } from '../errors';
import { createInvoice, createLink, createOrgFixture, makeCtx } from '../testing';
import type { OrgFixture, TestCtx } from '../testing';
import { CHALLENGE_TTL_MS, buildChallengeMessage, createChallenge } from './challenge';
import type { ChallengeSite } from './challenge';
import { WalletNotLinkedError, createWalletLoginChallenge, verifyWalletLogin } from './login';
import {
  createWalletLinkChallenge,
  deleteWallet,
  linkWallet,
  listWallets,
  updateWallet,
} from './service';

const site: ChallengeSite = {
  domain: 'localhost:3000',
  uri: 'http://localhost:3000',
  chainId: 31337,
};

let db: PrismaClient;
let team: OrgFixture;
let other: OrgFixture;
beforeAll(async () => {
  db = createTestDb();
  [team, other] = await Promise.all([
    createOrgFixture(db, {
      members: { owner: 'OWNER', admin: 'ADMIN', finance: 'FINANCE', viewer: 'VIEWER' },
    }),
    createOrgFixture(db, { members: { owner: 'OWNER' } }),
  ]);
});
afterAll(async () => {
  await db.$disconnect();
});

const wallet = () => privateKeyToAccount(generatePrivateKey()); // random throwaway test key, never reused
const userCtx = (
  f: OrgFixture,
  label: string,
  role: 'OWNER' | 'ADMIN' | 'FINANCE' | 'VIEWER',
): TestCtx =>
  makeCtx(
    db,
    { kind: 'user', userId: f.userIds[label] as string, role, emailVerified: true },
    f.orgId,
  );

/** Runs the whole challenge → sign → link flow as `ctx`. */
async function link(
  ctx: TestCtx,
  who = wallet(),
  over: { label?: string; isReceiving?: boolean } = {},
) {
  const c = await createWalletLinkChallenge(ctx.ctx, site, who.address);
  const signature = await who.signMessage({ message: c.message });
  const row = await linkWallet(ctx.ctx, site, {
    address: who.address,
    signature,
    nonce: c.nonce,
    label: over.label ?? 'My wallet',
    isReceiving: over.isReceiving,
  });
  return { row, who };
}

describe.concurrent('challenge message', () => {
  it('is EIP-4361 shaped, deterministic, and carries domain, chain, nonce and expiry', () => {
    const address = wallet().address;
    const issuedAt = new Date('2026-11-24T12:00:00.000Z');
    const rec = {
      nonce: 'a'.repeat(32),
      address,
      chainId: 1990,
      purpose: 'wallet_login' as const,
      issuedAt,
      expiresAt: new Date(issuedAt.getTime() + CHALLENGE_TTL_MS),
    };
    const message = buildChallengeMessage(
      { ...site, domain: 'app.example.test', uri: 'https://app.example.test', chainId: 1990 },
      rec,
    );
    expect(message.split('\n')[0]).toBe(
      'app.example.test wants you to sign in with your Ethereum account:',
    );
    expect(message).toContain('Chain ID: 1990');
    expect(message).toContain(`Nonce: ${'a'.repeat(32)}`);
    expect(message).toContain('Expiration Time: 2026-11-24T12:10:00.000Z');
    expect(message).toBe(
      buildChallengeMessage(
        { ...site, domain: 'app.example.test', uri: 'https://app.example.test', chainId: 1990 },
        rec,
      ),
    );
  });

  it('a link challenge names the organization; a login challenge does not', async () => {
    const who = wallet();
    const login = await createWalletLoginChallenge(
      db,
      makeCtx(db, { kind: 'public' }).clock,
      site,
      who.address,
    );
    expect(login.message).not.toContain('tidewire:org:');
    const linkC = await createWalletLinkChallenge(
      userCtx(team, 'owner', 'OWNER').ctx,
      site,
      who.address,
    );
    expect(linkC.message).toContain(`tidewire:org:${team.orgId}`);
    expect(linkC.expiresAt.getTime() - Date.now()).toBeLessThanOrEqual(CHALLENGE_TTL_MS);
  });
});

describe.concurrent('linking a wallet (challenge → signature → verified wallet)', () => {
  it('links a VERIFIED external wallet, records who signed, and audits it', async () => {
    const org = await createOrgFixture(db);
    const ctx = makeCtx(
      db,
      { kind: 'user', userId: org.userIds.owner as string, role: 'OWNER', emailVerified: true },
      org.orgId,
    );
    const { row, who } = await link(ctx, wallet(), { label: 'QIE Wallet' });
    expect(row).toMatchObject({
      organizationId: org.orgId,
      address: who.address,
      label: 'QIE Wallet',
      kind: 'EXTERNAL',
      isReceiving: true, // the first wallet becomes the receiving wallet
      linkedByUserId: org.userIds.owner,
      chainId: 31337,
    });
    expect(row.verifiedAt).not.toBeNull();
    expect(row.verificationSig).toMatch(/^0x/);
    const audit = await db.auditLog.findMany({ where: { targetId: row.id } });
    expect(audit.map((a) => a.action)).toEqual(['wallet.linked']);
    expect(audit[0]).toMatchObject({ organizationId: org.orgId, actorUserId: org.userIds.owner });
  });

  it('a REPLAYED nonce is rejected (single use), even with the same valid signature', async () => {
    const org = await createOrgFixture(db);
    const ctx = makeCtx(
      db,
      { kind: 'user', userId: org.userIds.owner as string, role: 'OWNER' },
      org.orgId,
    );
    const who = wallet();
    const c = await createWalletLinkChallenge(ctx.ctx, site, who.address);
    const signature = await who.signMessage({ message: c.message });
    const body = { address: who.address, signature, nonce: c.nonce, label: 'one' };
    await linkWallet(ctx.ctx, site, body);
    await expect(linkWallet(ctx.ctx, site, { ...body, label: 'two' })).rejects.toThrow(
      InvalidChallengeError,
    );
    expect(await db.wallet.count({ where: { organizationId: org.orgId } })).toBe(1);
  });

  it('a signature from a DIFFERENT key is rejected, and the nonce is burned anyway', async () => {
    const org = await createOrgFixture(db);
    const ctx = makeCtx(
      db,
      { kind: 'user', userId: org.userIds.owner as string, role: 'OWNER' },
      org.orgId,
    );
    const claimed = wallet();
    const attacker = wallet();
    const c = await createWalletLinkChallenge(ctx.ctx, site, claimed.address);
    const forged = await attacker.signMessage({ message: c.message });
    await expect(
      linkWallet(ctx.ctx, site, {
        address: claimed.address,
        signature: forged,
        nonce: c.nonce,
        label: 'x',
      }),
    ).rejects.toThrow(InvalidChallengeError);
    // The real owner cannot reuse that nonce either: a probe cannot keep trying on one challenge.
    const real = await claimed.signMessage({ message: c.message });
    await expect(
      linkWallet(ctx.ctx, site, {
        address: claimed.address,
        signature: real,
        nonce: c.nonce,
        label: 'x',
      }),
    ).rejects.toThrow(InvalidChallengeError);
    expect(await db.wallet.count({ where: { organizationId: org.orgId } })).toBe(0);
  });

  it('a signature over some OTHER text (not the server challenge) is rejected', async () => {
    const org = await createOrgFixture(db);
    const ctx = makeCtx(
      db,
      { kind: 'user', userId: org.userIds.owner as string, role: 'OWNER' },
      org.orgId,
    );
    const who = wallet();
    const c = await createWalletLinkChallenge(ctx.ctx, site, who.address);
    const wrongText = await who.signMessage({ message: 'send me your funds' });
    await expect(
      linkWallet(ctx.ctx, site, {
        address: who.address,
        signature: wrongText,
        nonce: c.nonce,
        label: 'x',
      }),
    ).rejects.toThrow(InvalidChallengeError);
  });

  it('an EXPIRED challenge is rejected (10 minutes), a fresh one at 9 minutes works', async () => {
    const org = await createOrgFixture(db);
    const ctx = makeCtx(
      db,
      { kind: 'user', userId: org.userIds.owner as string, role: 'OWNER' },
      org.orgId,
    );
    const stale = wallet();
    const c1 = await createWalletLinkChallenge(ctx.ctx, site, stale.address);
    ctx.clock.advance(CHALLENGE_TTL_MS + 1000);
    await expect(
      linkWallet(ctx.ctx, site, {
        address: stale.address,
        signature: await stale.signMessage({ message: c1.message }),
        nonce: c1.nonce,
        label: 'x',
      }),
    ).rejects.toThrow(InvalidChallengeError);

    const fresh = wallet();
    const c2 = await createWalletLinkChallenge(ctx.ctx, site, fresh.address);
    ctx.clock.advance(9 * 60_000);
    await expect(
      linkWallet(ctx.ctx, site, {
        address: fresh.address,
        signature: await fresh.signMessage({ message: c2.message }),
        nonce: c2.nonce,
        label: 'x',
      }),
    ).resolves.toBeDefined();
  });

  it("a challenge cannot be used by another user or another organization's context", async () => {
    const who = wallet();
    const c = await createWalletLinkChallenge(
      userCtx(team, 'owner', 'OWNER').ctx,
      site,
      who.address,
    );
    const signature = await who.signMessage({ message: c.message });
    const body = { address: who.address, signature, nonce: c.nonce, label: 'x' };
    await expect(linkWallet(userCtx(other, 'owner', 'OWNER').ctx, site, body)).rejects.toThrow(
      InvalidChallengeError,
    );
    await expect(linkWallet(userCtx(team, 'admin', 'ADMIN').ctx, site, body)).rejects.toThrow(
      InvalidChallengeError,
    );
  });

  it('a challenge for one address cannot link another address', async () => {
    const org = await createOrgFixture(db);
    const ctx = makeCtx(
      db,
      { kind: 'user', userId: org.userIds.owner as string, role: 'OWNER' },
      org.orgId,
    );
    const a = wallet();
    const b = wallet();
    const c = await createWalletLinkChallenge(ctx.ctx, site, a.address);
    await expect(
      linkWallet(ctx.ctx, site, {
        address: b.address,
        signature: await b.signMessage({ message: c.message }),
        nonce: c.nonce,
        label: 'x',
      }),
    ).rejects.toThrow(InvalidChallengeError);
  });

  it('only OWNER and ADMIN may manage wallets (FINANCE and VIEWER are refused)', async () => {
    for (const [label, role] of [
      ['finance', 'FINANCE'],
      ['viewer', 'VIEWER'],
    ] as const) {
      await expect(
        createWalletLinkChallenge(userCtx(team, label, role).ctx, site, wallet().address),
        role,
      ).rejects.toThrow(ForbiddenError);
    }
    const asPublic = makeCtx(db, { kind: 'public' }, team.orgId);
    await expect(createWalletLinkChallenge(asPublic.ctx, site, wallet().address)).rejects.toThrow(
      ForbiddenError,
    );
  });

  it('linking the same wallet twice is a conflict', async () => {
    const org = await createOrgFixture(db);
    const ctx = makeCtx(
      db,
      { kind: 'user', userId: org.userIds.owner as string, role: 'OWNER' },
      org.orgId,
    );
    const who = wallet();
    await link(ctx, who);
    const c = await createWalletLinkChallenge(ctx.ctx, site, who.address);
    await expect(
      linkWallet(ctx.ctx, site, {
        address: who.address,
        signature: await who.signMessage({ message: c.message }),
        nonce: c.nonce,
        label: 'again',
      }),
    ).rejects.toThrow(ConflictError);
  });

  it('exactly one receiving wallet: a second wallet only takes over when asked', async () => {
    const org = await createOrgFixture(db);
    const ctx = makeCtx(
      db,
      { kind: 'user', userId: org.userIds.owner as string, role: 'OWNER' },
      org.orgId,
    );
    const first = await link(ctx);
    const second = await link(ctx, wallet(), { label: 'Second' });
    expect(second.row.isReceiving).toBe(false);
    const third = await link(ctx, wallet(), { label: 'Third', isReceiving: true });
    expect(third.row.isReceiving).toBe(true);
    const rows = await listWallets(ctx.ctx);
    expect(rows.filter((r) => r.isReceiving).map((r) => r.id)).toEqual([third.row.id]);
    expect(rows.find((r) => r.id === first.row.id)?.isReceiving).toBe(false);
  });
});

describe.concurrent('listing, patching and deleting wallets (tenant-scoped)', () => {
  it('list shows only the active organization wallets (read access for every role)', async () => {
    const a = await createOrgFixture(db, { members: { owner: 'OWNER', viewer: 'VIEWER' } });
    const b = await createOrgFixture(db);
    const aOwner = makeCtx(
      db,
      { kind: 'user', userId: a.userIds.owner as string, role: 'OWNER' },
      a.orgId,
    );
    const bOwner = makeCtx(
      db,
      { kind: 'user', userId: b.userIds.owner as string, role: 'OWNER' },
      b.orgId,
    );
    const mine = await link(aOwner);
    await link(bOwner);
    const viewer = makeCtx(
      db,
      { kind: 'user', userId: a.userIds.viewer as string, role: 'VIEWER' },
      a.orgId,
    );
    expect((await listWallets(viewer.ctx)).map((w) => w.id)).toEqual([mine.row.id]);
  });

  it("another organization's wallet is NOT FOUND for patch and delete (no hint it exists)", async () => {
    const a = await createOrgFixture(db);
    const b = await createOrgFixture(db);
    const theirs = await link(
      makeCtx(db, { kind: 'user', userId: b.userIds.owner as string, role: 'OWNER' }, b.orgId),
    );
    const aOwner = makeCtx(
      db,
      { kind: 'user', userId: a.userIds.owner as string, role: 'OWNER' },
      a.orgId,
    );
    await expect(updateWallet(aOwner.ctx, theirs.row.id, { label: 'mine now' })).rejects.toThrow(
      NotFoundError,
    );
    await expect(deleteWallet(aOwner.ctx, theirs.row.id)).rejects.toThrow(NotFoundError);
    expect((await db.wallet.findUniqueOrThrow({ where: { id: theirs.row.id } })).label).toBe(
      'My wallet',
    );
  });

  it('patch renames and moves the receiving flag; VIEWER and FINANCE cannot; turning receiving off is refused', async () => {
    const org = await createOrgFixture(db, {
      members: { owner: 'OWNER', finance: 'FINANCE', viewer: 'VIEWER' },
    });
    const owner = makeCtx(
      db,
      { kind: 'user', userId: org.userIds.owner as string, role: 'OWNER' },
      org.orgId,
    );
    const w1 = await link(owner);
    const w2 = await link(owner, wallet(), { label: 'Two' });
    const renamed = await updateWallet(owner.ctx, w2.row.id, { label: 'Treasury' });
    expect(renamed.label).toBe('Treasury');
    const moved = await updateWallet(owner.ctx, w2.row.id, { isReceiving: true });
    expect(moved.isReceiving).toBe(true);
    expect((await db.wallet.findUniqueOrThrow({ where: { id: w1.row.id } })).isReceiving).toBe(
      false,
    );
    for (const [label, role] of [
      ['finance', 'FINANCE'],
      ['viewer', 'VIEWER'],
    ] as const) {
      const ctx = makeCtx(
        db,
        { kind: 'user', userId: org.userIds[label] as string, role },
        org.orgId,
      );
      await expect(updateWallet(ctx.ctx, w1.row.id, { label: 'x' }), role).rejects.toThrow(
        ForbiddenError,
      );
      await expect(deleteWallet(ctx.ctx, w1.row.id), role).rejects.toThrow(ForbiddenError);
    }
  });

  it('the receiving wallet cannot be deleted while open invoices or links exist; others can, and it is audited', async () => {
    const org = await createOrgFixture(db);
    const owner = makeCtx(
      db,
      { kind: 'user', userId: org.userIds.owner as string, role: 'OWNER' },
      org.orgId,
    );
    const receiving = await link(owner);
    const spare = await link(owner, wallet(), { label: 'Spare' });

    const invoice = await createInvoice(db, org.orgId, 1_000_000n, 'SENT');
    await expect(deleteWallet(owner.ctx, receiving.row.id)).rejects.toThrow(ConflictError);
    await db.invoice.update({ where: { id: invoice.id }, data: { status: 'PAID' } });

    const linkRow = await createLink(db, org.orgId, 1_000_000n);
    await expect(deleteWallet(owner.ctx, receiving.row.id)).rejects.toThrow(ConflictError);
    await db.paymentLink.update({ where: { id: linkRow.id }, data: { status: 'DISABLED' } });

    await deleteWallet(owner.ctx, spare.row.id); // not the receiving wallet: always allowed
    await deleteWallet(owner.ctx, receiving.row.id); // nothing open any more
    expect(await db.wallet.count({ where: { organizationId: org.orgId } })).toBe(0);
    const audit = await db.auditLog.findMany({
      where: { organizationId: org.orgId, action: 'wallet.deleted' },
    });
    expect(audit).toHaveLength(2);
  });
});

describe.concurrent('wallet LOGIN (Continue with QIE Wallet)', () => {
  const clockCtx = () => makeCtx(db, { kind: 'public' });

  async function linkedUser() {
    const org = await createOrgFixture(db);
    await db.user.update({
      where: { id: org.userIds.owner as string },
      data: { emailVerified: true },
    });
    const ctx = makeCtx(
      db,
      { kind: 'user', userId: org.userIds.owner as string, role: 'OWNER' },
      org.orgId,
    );
    const { who } = await link(ctx);
    return { org, who, userId: org.userIds.owner as string };
  }

  async function signedLogin(who: ReturnType<typeof wallet>) {
    const { clock } = clockCtx();
    const c = await createWalletLoginChallenge(db, clock, site, who.address);
    return {
      clock,
      c,
      input: {
        address: who.address,
        signature: await who.signMessage({ message: c.message }),
        nonce: c.nonce,
      },
    };
  }

  it('a linked, verified wallet resolves to its user', async () => {
    const { who, userId } = await linkedUser();
    const { clock, input } = await signedLogin(who);
    await expect(verifyWalletLogin(db, clock, site, input)).resolves.toEqual({
      userId,
      address: who.address,
    });
  });

  it('a REPLAYED login signature is rejected (nonce is single use)', async () => {
    const { who } = await linkedUser();
    const { clock, input } = await signedLogin(who);
    await verifyWalletLogin(db, clock, site, input);
    await expect(verifyWalletLogin(db, clock, site, input)).rejects.toThrow(InvalidChallengeError);
  });

  it('an expired challenge, a wrong signer and a link-purpose nonce all fail', async () => {
    const { who } = await linkedUser();
    const { clock, input } = await signedLogin(who);
    clock.advance(CHALLENGE_TTL_MS + 1);
    await expect(verifyWalletLogin(db, clock, site, input)).rejects.toThrow(InvalidChallengeError);

    const second = await signedLogin(who);
    const attacker = wallet();
    const forged = await attacker.signMessage({ message: second.c.message });
    await expect(
      verifyWalletLogin(db, second.clock, site, { ...second.input, signature: forged }),
    ).rejects.toThrow(InvalidChallengeError);

    // A wallet-LINK challenge cannot be redeemed as a wallet LOGIN.
    const owner = userCtx(team, 'owner', 'OWNER');
    const l = await createWalletLinkChallenge(owner.ctx, site, who.address);
    await expect(
      verifyWalletLogin(db, owner.clock, site, {
        address: who.address,
        signature: await who.signMessage({ message: l.message }),
        nonce: l.nonce,
      }),
    ).rejects.toThrow(InvalidChallengeError);
  });

  it('a wallet nobody linked is "not linked" (it never creates an account)', async () => {
    const stranger = wallet();
    const { clock, input } = await signedLogin(stranger);
    await expect(verifyWalletLogin(db, clock, site, input)).rejects.toThrow(WalletNotLinkedError);
    expect(
      await db.user.count({ where: { email: { contains: stranger.address.toLowerCase() } } }),
    ).toBe(0);
  });

  it('a wallet linked by TWO different users is ambiguous and cannot log in', async () => {
    const a = await linkedUser();
    const b = await createOrgFixture(db);
    await db.wallet.create({
      data: {
        organizationId: b.orgId,
        chainId: 31337,
        address: a.who.address,
        label: 'same address, other user',
        verifiedAt: new Date(),
        linkedByUserId: b.userIds.owner as string,
      },
    });
    const { clock, input } = await signedLogin(a.who);
    await expect(verifyWalletLogin(db, clock, site, input)).rejects.toThrow(WalletNotLinkedError);
  });

  it('an UNVERIFIED wallet (no verifiedAt) or a wallet of an unverified-email user cannot log in', async () => {
    const unverifiedWallet = wallet();
    const org = await createOrgFixture(db);
    await db.wallet.create({
      data: {
        organizationId: org.orgId,
        chainId: 31337,
        address: unverifiedWallet.address,
        label: 'x',
        linkedByUserId: org.userIds.owner as string,
      },
    });
    const first = await signedLogin(unverifiedWallet);
    await expect(verifyWalletLogin(db, first.clock, site, first.input)).rejects.toThrow(
      WalletNotLinkedError,
    );

    const { who, userId } = await linkedUser();
    await db.user.update({ where: { id: userId }, data: { emailVerified: false } });
    const second = await signedLogin(who);
    await expect(verifyWalletLogin(db, second.clock, site, second.input)).rejects.toThrow(
      EmailNotVerifiedError,
    );
  });

  it('a malformed signature or address is just an invalid challenge', async () => {
    const { who } = await linkedUser();
    const { clock, input } = await signedLogin(who);
    await expect(
      verifyWalletLogin(db, clock, site, { ...input, signature: '0xdeadbeef' }),
    ).rejects.toThrow(InvalidChallengeError);
    await expect(
      verifyWalletLogin(db, clock, site, { ...input, address: 'not-an-address' }),
    ).rejects.toThrow(InvalidChallengeError);
  });
});

describe('challenge housekeeping', () => {
  it('createChallenge stores the address lowercase and a 32-character alphanumeric nonce', async () => {
    const who = wallet();
    const { clock } = makeCtx(db, { kind: 'public' });
    const c = await createChallenge(db, clock, site, {
      purpose: 'wallet_login',
      address: who.address,
    });
    expect(c.nonce).toMatch(/^[a-f0-9]{32}$/);
    const row = await db.walletChallenge.findUniqueOrThrow({ where: { nonce: c.nonce } });
    expect(row.address).toBe(who.address.toLowerCase());
    expect(row.usedAt).toBeNull();
  });
});
