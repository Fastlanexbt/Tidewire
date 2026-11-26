import type { PrismaClient } from '@tidewire/db';
import { createTestDb, uid } from '@tidewire/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { COUNTRY_CODES, isCountryCode } from './countries';
import { RESERVED_HANDLES, isHandleAvailable, normalizeHandle, validateHandle } from './handles';
import { passwordProblem } from './password-policy';
import { displayIdentity, passBadge, qieId, shortAddress, unavailableQieId } from './qie-id';

describe('handles', () => {
  it('normalizes: trims, drops one leading @, lowercases', () => {
    expect(normalizeHandle('  @Ada_99 ')).toBe('ada_99');
    expect(normalizeHandle('@@x')).toBe('@x');
  });

  it.each(['abc', 'ada_lovelace', 'a1b2c3', '___', '12345678901234567890'])('accepts %s', (h) => {
    expect(validateHandle(h)).toEqual({ ok: true, handle: h });
  });

  it.each([
    ['ab', 'too short'],
    ['a'.repeat(21), 'too long'],
    ['has space', 'space'],
    ['dot.ted', 'dot'],
    ['dash-ed', 'dash'],
    ['émile', 'non-ascii'],
    ['0x' + 'ab'.repeat(20), 'an address'],
    ['', 'empty'],
  ])('rejects %s (%s) as a format problem', (h) => {
    const r = validateHandle(h);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe('format');
  });

  it('blocks reserved words, in any case and with an @', () => {
    for (const w of ['admin', 'support', 'tidewire', 'qie', 'Admin', '@SUPPORT']) {
      const r = validateHandle(w);
      expect(r.ok, w).toBe(false);
      if (!r.ok) expect(r.reason).toBe('reserved');
    }
    for (const w of ['admin', 'support', 'tidewire', 'qie'])
      expect(RESERVED_HANDLES.has(w)).toBe(true);
  });
});

describe('handle availability (against the database)', () => {
  let db: PrismaClient;
  beforeAll(() => {
    db = createTestDb();
  });
  afterAll(async () => {
    await db.$disconnect();
  });

  it('is false once a user OR an organization holds the handle, and the database refuses a mixed-case spelling', async () => {
    const userHandle = uid('u').replace(/-/g, '_').slice(0, 18).toLowerCase();
    const orgHandle = uid('o').replace(/-/g, '_').slice(0, 18).toLowerCase();
    expect(await isHandleAvailable(db, userHandle)).toBe(true);
    await db.user.create({
      data: { email: `${userHandle}@tidewire.test`, name: 'h', handle: userHandle },
    });
    await db.organization.create({ data: { name: 'h', slug: uid('s'), handle: orgHandle } });
    expect(await isHandleAvailable(db, userHandle)).toBe(false);
    expect(await isHandleAvailable(db, orgHandle)).toBe(false);
    await expect(
      db.user.create({
        data: { email: `${uid('x')}@tidewire.test`, name: 'h', handle: 'MixedCase' },
      }),
    ).rejects.toThrow(/user_handle_format|check constraint/i);
  });
});

describe('password policy', () => {
  it('accepts a long, uncommon password', () => {
    expect(
      passwordProblem('violet-harbor-lantern-42', { email: 'sam@x.test', name: 'Sam Doe' }),
    ).toBeNull();
  });
  it('rejects short, common, repeated and personal passwords', () => {
    expect(passwordProblem('short')).toBe('too_short');
    expect(passwordProblem('x'.repeat(129))).toBe('too_long');
    expect(passwordProblem('Password123')).toBe('too_common');
    expect(passwordProblem('QWERTYUIOP')).toBe('too_common');
    expect(passwordProblem('aaaaaaaaaaaa')).toBe('too_common');
    expect(passwordProblem('godwin-is-great-1', { email: 'godwin@x.test' })).toBe(
      'contains_personal_info',
    );
    expect(passwordProblem('my-name-is-olivia-9', { name: 'Olivia Owner' })).toBe(
      'contains_personal_info',
    );
  });
  it('does not flag a short email local part or name (too many false positives)', () => {
    expect(
      passwordProblem('violet-harbor-lantern-42', { email: 'al@x.test', name: 'Al' }),
    ).toBeNull();
  });
});

describe('countries', () => {
  it('has the 249 ISO 3166-1 alpha-2 codes, all unique and two letters', () => {
    expect(COUNTRY_CODES).toHaveLength(249);
    expect(new Set(COUNTRY_CODES).size).toBe(249);
    expect(COUNTRY_CODES.every((c) => /^[A-Z]{2}$/.test(c))).toBe(true);
  });
  it('knows real codes and rejects others (case-insensitive)', () => {
    for (const c of ['US', 'ng', 'RW', 'KE', 'GB']) expect(isCountryCode(c)).toBe(true);
    for (const c of ['XX', 'UK', 'USA', '']) expect(isCountryCode(c)).toBe(false);
  });
});

describe('QIE ID adapter (QIE_ECOSYSTEM.md §5): returns null / unknown and shows NO badge', () => {
  const ADDRESS = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';

  it('resolves nothing, finds no name and reports unknown', async () => {
    const adapter = qieId();
    expect(adapter).toBe(unavailableQieId);
    expect(await adapter.resolveName('john.qie')).toBeNull();
    expect(await adapter.resolveName('xyr34567.qie')).toBeNull();
    expect(await adapter.reverseLookup(ADDRESS)).toBeNull();
    expect(await adapter.getPassStatus(ADDRESS)).toBe('unknown');
  });

  it('only a real "verified" earns a badge: unknown and unverified show nothing', async () => {
    expect(passBadge(await qieId().getPassStatus(ADDRESS))).toBeNull();
    expect(passBadge('unknown')).toBeNull();
    expect(passBadge('unverified')).toBeNull();
    expect(passBadge('verified')).toBe('verified-with-qie-pass');
  });

  it('falls back to @handle, then to the short address', async () => {
    expect(await displayIdentity(qieId(), { address: ADDRESS, handle: 'ada' })).toEqual({
      label: '@ada',
      source: 'handle',
    });
    expect(await displayIdentity(qieId(), { address: ADDRESS })).toEqual({
      label: '0x7099…79C8',
      source: 'address',
    });
    expect(shortAddress(ADDRESS)).toBe('0x7099…79C8');
  });

  it('would use a QIE ID name when an adapter has one (the seam works)', async () => {
    const adapter = { ...unavailableQieId, reverseLookup: async () => 'ada.qie' };
    expect(await displayIdentity(adapter, { address: ADDRESS, handle: 'ada' })).toEqual({
      label: 'ada.qie',
      source: 'qie-id',
    });
  });
});
