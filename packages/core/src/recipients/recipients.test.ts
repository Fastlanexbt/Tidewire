import type { PrismaClient } from '@tidewire/db';
import { createTestDb } from '@tidewire/db/testing';
import { getAddress } from 'viem';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ConflictError, ForbiddenError, NotFoundError } from '../errors';
import { createOrgFixture, makeCtx, randomAddress } from '../testing';
import type { OrgFixture } from '../testing';
import { createRecipientBody, listRecipientsQuery, patchRecipientBody } from './schemas';
import {
  archiveRecipient,
  createRecipient,
  getRecipient,
  listRecipients,
  updateRecipient,
} from './service';

let db: PrismaClient;
let a: OrgFixture;
let b: OrgFixture;
beforeAll(async () => {
  db = createTestDb();
  [a, b] = await Promise.all([
    createOrgFixture(db, { members: { owner: 'OWNER', finance: 'FINANCE', viewer: 'VIEWER' } }),
    createOrgFixture(db),
  ]);
});
afterAll(async () => {
  await db.$disconnect();
});

const as = (org: OrgFixture, who: string, role: 'OWNER' | 'FINANCE' | 'VIEWER' = 'OWNER') =>
  makeCtx(
    db,
    { kind: 'user', userId: org.userIds[who] ?? '', role, emailVerified: true },
    org.orgId,
  ).ctx;
const owner = () => as(a, 'owner');
const query = (over: object = {}) => listRecipientsQuery.parse(over);
const body = (over: Record<string, unknown> = {}) =>
  createRecipientBody.parse({
    type: 'INDIVIDUAL',
    name: 'Ada Okafor',
    walletAddress: randomAddress(),
    ...over,
  });

describe('input validation', () => {
  it('checksums the wallet address and rejects anything that is not an address', () => {
    const lower = `0x${'ab'.repeat(20)}`;
    expect(body({ walletAddress: lower }).walletAddress).toBe(getAddress(lower));
    expect(() => body({ walletAddress: '0x123' })).toThrow();
    expect(() => body({ walletAddress: 'not an address' })).toThrow();
  });

  it('treats blank optional fields as absent, validates email and country, and refuses unknown fields', () => {
    const ok = body({ email: '', country: '', notes: '  ' });
    expect(ok.email).toBeUndefined();
    expect(ok.country).toBeUndefined();
    expect(ok.notes).toBeUndefined();
    expect(() => body({ email: 'nope' })).toThrow();
    expect(() => body({ country: 'ZZZ' })).toThrow();
    expect(body({ country: 'ng' }).country).toBe('NG');
    expect(() => body({ verifiedAt: new Date() })).toThrow(); // no mass assignment
    expect(() => body({ name: '   ' })).toThrow();
  });

  it('a patch needs at least one change; "" clears an optional field', () => {
    expect(() => patchRecipientBody.parse({})).toThrow();
    expect(patchRecipientBody.parse({ email: '' }).email).toBe('');
    expect(patchRecipientBody.parse({ restore: true }).restore).toBe(true);
    expect(() => patchRecipientBody.parse({ restore: false })).toThrow();
  });
});

describe('create, read, search', () => {
  it('creates a recipient with a checksummed address and an audit row', async () => {
    const raw = randomAddress();
    const r = await createRecipient(
      owner(),
      31337,
      body({ walletAddress: raw, name: 'Chidi Obi' }),
    );
    expect(r.walletAddress).toBe(getAddress(raw));
    expect(r).toMatchObject({
      organizationId: a.orgId,
      chainId: 31337,
      archivedAt: null,
      verifiedAt: null,
    });
    const audit = await db.auditLog.findFirst({
      where: { targetId: r.id, action: 'recipient.created' },
    });
    expect(audit?.organizationId).toBe(a.orgId);
  });

  it('a duplicate wallet in the same organization is 409 (any letter case), but another organization may use it', async () => {
    const raw = randomAddress();
    await createRecipient(owner(), 31337, body({ walletAddress: raw }));
    await expect(
      createRecipient(
        owner(),
        31337,
        body({ walletAddress: raw.toUpperCase().replace('0X', '0x') }),
      ),
    ).rejects.toThrow(ConflictError);
    await expect(
      createRecipient(as(b, 'owner'), 31337, body({ walletAddress: raw })),
    ).resolves.toMatchObject({ organizationId: b.orgId });
  });

  it('two simultaneous creates of the same wallet: one wins, one gets 409 (never a 500)', async () => {
    const raw = randomAddress();
    const results = await Promise.allSettled([
      createRecipient(owner(), 31337, body({ walletAddress: raw })),
      createRecipient(owner(), 31337, body({ walletAddress: raw })),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const lost = results.find((r) => r.status === 'rejected') as PromiseRejectedResult;
    expect(lost.reason).toBeInstanceOf(ConflictError);
  });

  it('lists by name with search over name, email and wallet, and pages with a cursor', async () => {
    const org = await createOrgFixture(db);
    const ctx = as(org, 'owner');
    const names = ['Zed Zulu', 'Amara Bello', 'Mia Chen', 'Bola Ade'];
    for (const [i, name] of names.entries()) {
      await createRecipient(
        ctx,
        31337,
        body({ name, email: i === 2 ? 'mia@example.test' : undefined }),
      );
    }
    const all = await listRecipients(ctx, query());
    expect(all.data.map((r) => r.name)).toEqual([
      'Amara Bello',
      'Bola Ade',
      'Mia Chen',
      'Zed Zulu',
    ]);

    expect((await listRecipients(ctx, query({ q: 'ZULU' }))).data.map((r) => r.name)).toEqual([
      'Zed Zulu',
    ]);
    expect((await listRecipients(ctx, query({ q: 'mia@' }))).data.map((r) => r.name)).toEqual([
      'Mia Chen',
    ]);
    const byWallet = all.data[1]!.walletAddress.slice(2, 12);
    expect((await listRecipients(ctx, query({ q: byWallet }))).data.map((r) => r.name)).toEqual([
      'Bola Ade',
    ]);

    const first = await listRecipients(ctx, query({ limit: 3 }));
    expect(first.data).toHaveLength(3);
    expect(first.nextCursor).not.toBeNull();
    const second = await listRecipients(ctx, query({ limit: 3, cursor: first.nextCursor! }));
    expect(second.data.map((r) => r.name)).toEqual(['Zed Zulu']);
    expect(second.nextCursor).toBeNull();
  });
});

describe('update and archive', () => {
  it('edits fields, clears optional ones, and a new address resets verification with an audit row', async () => {
    const r = await createRecipient(owner(), 31337, body({ email: 'a@example.test', notes: 'n' }));
    await db.recipient.update({ where: { id: r.id }, data: { verifiedAt: new Date() } });

    const renamed = await updateRecipient(
      owner(),
      r.id,
      patchRecipientBody.parse({ name: 'Renamed', email: '' }),
    );
    expect(renamed).toMatchObject({ name: 'Renamed', email: null, notes: 'n' });
    expect(renamed.verifiedAt).not.toBeNull(); // same address: verification kept

    const moved = randomAddress();
    const next = await updateRecipient(
      owner(),
      r.id,
      patchRecipientBody.parse({ walletAddress: moved }),
    );
    expect(next.walletAddress).toBe(getAddress(moved));
    expect(next.verifiedAt).toBeNull();
    const audit = await db.auditLog.findFirst({
      where: { targetId: r.id, action: 'recipient.wallet_changed' },
    });
    expect(audit?.metadata).toMatchObject({ from: r.walletAddress, to: getAddress(moved) });
  });

  it('refuses to move a recipient onto a wallet another recipient already has', async () => {
    const one = await createRecipient(owner(), 31337, body());
    const two = await createRecipient(owner(), 31337, body());
    await expect(
      updateRecipient(
        owner(),
        two.id,
        patchRecipientBody.parse({ walletAddress: one.walletAddress }),
      ),
    ).rejects.toThrow(ConflictError);
  });

  it('archive hides the recipient from the list, keeps it readable, is idempotent, and restore brings it back', async () => {
    const org = await createOrgFixture(db);
    const ctx = as(org, 'owner');
    const r = await createRecipient(ctx, 31337, body());
    const archived = await archiveRecipient(ctx, r.id);
    expect(archived.archivedAt).not.toBeNull();
    expect((await archiveRecipient(ctx, r.id)).archivedAt).toEqual(archived.archivedAt);
    expect((await listRecipients(ctx, query())).data).toHaveLength(0);
    expect(
      (await listRecipients(ctx, query({ status: 'archived' }))).data.map((x) => x.id),
    ).toEqual([r.id]);
    expect((await getRecipient(ctx, r.id)).id).toBe(r.id);
    // The wallet stays taken while archived: creating it again points the person at the archived one.
    await expect(
      createRecipient(ctx, 31337, body({ walletAddress: r.walletAddress })),
    ).rejects.toThrow(/may be archived/);
    const restored = await updateRecipient(ctx, r.id, patchRecipientBody.parse({ restore: true }));
    expect(restored.archivedAt).toBeNull();
    expect((await listRecipients(ctx, query())).data).toHaveLength(1);
  });
});

describe('who may do what', () => {
  it("another organization's recipient is not found (read, edit, archive)", async () => {
    const mine = await createRecipient(owner(), 31337, body());
    const theirs = as(b, 'owner');
    await expect(getRecipient(theirs, mine.id)).rejects.toThrow(NotFoundError);
    await expect(
      updateRecipient(theirs, mine.id, patchRecipientBody.parse({ name: 'x' })),
    ).rejects.toThrow(NotFoundError);
    await expect(archiveRecipient(theirs, mine.id)).rejects.toThrow(NotFoundError);
    expect((await listRecipients(theirs, query({ q: mine.walletAddress }))).data).toEqual([]);
  });

  it('a viewer can read but not add, edit or archive; finance can manage', async () => {
    const r = await createRecipient(owner(), 31337, body());
    const viewer = as(a, 'viewer', 'VIEWER');
    await expect(listRecipients(viewer, query())).resolves.toBeDefined();
    await expect(createRecipient(viewer, 31337, body())).rejects.toThrow(ForbiddenError);
    await expect(
      updateRecipient(viewer, r.id, patchRecipientBody.parse({ name: 'x' })),
    ).rejects.toThrow(ForbiddenError);
    await expect(archiveRecipient(viewer, r.id)).rejects.toThrow(ForbiddenError);
    await expect(
      createRecipient(as(a, 'finance', 'FINANCE'), 31337, body()),
    ).resolves.toBeDefined();
  });

  it('a request with no organization is refused', async () => {
    const ctx = makeCtx(db, { kind: 'user', userId: 'x', role: 'OWNER', emailVerified: true }).ctx;
    await expect(listRecipients(ctx, query())).rejects.toThrow(ForbiddenError);
  });
});
