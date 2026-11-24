import { PaymentStatus } from '@tidewire/db';
import { describe, expect, it } from 'vitest';
import { TRANSITIONS, candidatesFor, statusesFor } from './transitions';
import type { Trigger } from './types';

const ALL_STATUSES = Object.values(PaymentStatus);
const ALL_TRIGGERS = [...new Set(TRANSITIONS.map((t) => t.trigger))] as Trigger[];

/** The approved table (PAYMENT_ENGINE.md §3.1), transcribed independently: trigger → [from statuses → to]. */
const EXPECTED: [Trigger, string[], string][] = [
  ['submit', ['DRAFT'], 'PENDING_APPROVAL'],
  ['submit', ['DRAFT'], 'AWAITING_FUNDING'],
  ['approve', ['PENDING_APPROVAL'], 'AWAITING_FUNDING'],
  ['reject', ['PENDING_APPROVAL'], 'CANCELLED'],
  ['cancel', ['DRAFT', 'PENDING_APPROVAL', 'AWAITING_FUNDING'], 'CANCELLED'],
  ['reportTx', ['AWAITING_FUNDING'], 'SETTLING'],
  ['expire', ['AWAITING_FUNDING'], 'EXPIRED'],
  ['expire', ['AWAITING_FUNDING'], 'UNDER_REVIEW'], // only when mismatched transfers were seen
  ['chainSettled', ['AWAITING_FUNDING', 'SETTLING'], 'SETTLED_ON_CHAIN'],
  ['txFailed', ['SETTLING'], 'FAILED'],
  ['txFailed', ['SETTLING'], 'UNDER_REVIEW'], // only when mismatched transfers were seen
  ['complete', ['SETTLED_ON_CHAIN'], 'COMPLETED'],
  ['mismatchSeen', ['AWAITING_FUNDING'], 'AWAITING_FUNDING'], // recorded, status unchanged
  ['mismatchSeen', ['SETTLING'], 'SETTLING'],
  ['settlementBlocked', ['AWAITING_FUNDING', 'SETTLING'], 'UNDER_REVIEW'],
  ['lateSettlement', ['EXPIRED', 'FAILED', 'CANCELLED'], 'UNDER_REVIEW'],
  ['adminAccept', ['UNDER_REVIEW'], 'SETTLED_ON_CHAIN'],
  ['adminMarkFailed', ['UNDER_REVIEW'], 'FAILED'],
  ['providerInitiated', ['SETTLED_ON_CHAIN'], 'PAYOUT_PROCESSING'],
  ['providerCompleted', ['PAYOUT_PROCESSING'], 'COMPLETED'],
  ['providerFailed', ['PAYOUT_PROCESSING'], 'FAILED'],
];

const pairs = (rows: readonly { trigger: Trigger; from: readonly string[]; to: string }[]) =>
  rows.flatMap((r) => r.from.map((f) => `${r.trigger}:${f}->${r.to}`)).sort();

describe('transition table (data, PAYMENT_ENGINE.md §3.1)', () => {
  it('is exactly the approved table: no more, no fewer transitions', () => {
    const expected = pairs(EXPECTED.map(([trigger, from, to]) => ({ trigger, from, to })));
    expect(pairs(TRANSITIONS)).toEqual(expected);
  });

  it('every status and trigger it mentions is real', () => {
    for (const t of TRANSITIONS) {
      expect(ALL_STATUSES).toContain(t.to);
      for (const f of t.from) expect(ALL_STATUSES).toContain(f);
      expect(t.sources.length).toBeGreaterThan(0);
    }
  });

  it('every (trigger, status) pair NOT in the table has no candidate row (so the engine throws InvalidTransitionError)', () => {
    let checked = 0;
    for (const trigger of ALL_TRIGGERS) {
      const allowed = new Set(statusesFor(trigger));
      for (const status of ALL_STATUSES) {
        checked += 1;
        if (allowed.has(status))
          expect(
            candidatesFor(trigger, status).length,
            `${trigger} from ${status}`,
          ).toBeGreaterThan(0);
        else expect(candidatesFor(trigger, status), `${trigger} from ${status}`).toEqual([]);
      }
    }
    expect(checked).toBe(ALL_TRIGGERS.length * ALL_STATUSES.length);
  });

  it('COMPLETED, CANCELLED, EXPIRED and REFUNDED have exactly the exits the approved table gives', () => {
    const exits = (status: string) =>
      TRANSITIONS.filter((t) => t.from.includes(status as PaymentStatus))
        .map((t) => t.trigger)
        .sort();
    expect(exits('COMPLETED')).toEqual([]); // final
    expect(exits('REFUNDED')).toEqual([]);
    expect(exits('CANCELLED')).toEqual(['lateSettlement']); // only late money can move it
    expect(exits('EXPIRED')).toEqual(['lateSettlement']);
    expect(exits('FAILED')).toEqual(['lateSettlement']);
    expect(exits('UNDER_REVIEW')).toEqual(['adminAccept', 'adminMarkFailed']); // only an admin resolves it
  });

  it('only the INDEXER can say money moved (chainSettled, mismatchSeen, settlementBlocked, lateSettlement)', () => {
    for (const trigger of [
      'chainSettled',
      'mismatchSeen',
      'settlementBlocked',
      'lateSettlement',
    ] as const) {
      for (const row of TRANSITIONS.filter((t) => t.trigger === trigger))
        expect(row.sources, trigger).toEqual(['indexer']);
    }
  });

  it('a signed-in user or public payer can only ever reach SETTLING, never a settled state', () => {
    const settled = new Set(['SETTLED_ON_CHAIN', 'COMPLETED', 'PAYOUT_PROCESSING', 'UNDER_REVIEW']);
    for (const row of TRANSITIONS.filter((t) =>
      t.sources.some((s) => s === 'user' || s === 'public'),
    )) {
      expect(settled.has(row.to), `${row.trigger} -> ${row.to}`).toBe(false);
    }
  });

  it('the admin exits are admin-only, and completion is system-only', () => {
    for (const trigger of ['adminAccept', 'adminMarkFailed'] as const) {
      for (const row of TRANSITIONS.filter((t) => t.trigger === trigger))
        expect(row.sources).toEqual(['admin']);
    }
    for (const row of TRANSITIONS.filter((t) => t.trigger === 'complete'))
      expect(row.sources).toEqual(['system']);
  });

  it('H2 provider transitions exist in the table but only for the provider actor', () => {
    for (const trigger of ['providerInitiated', 'providerCompleted', 'providerFailed'] as const) {
      for (const row of TRANSITIONS.filter((t) => t.trigger === trigger))
        expect(row.sources).toEqual(['provider']);
    }
  });

  it("a mismatched event can NEVER change a payable payment's status (dust cannot freeze a payment)", () => {
    const seen = TRANSITIONS.filter((t) => t.trigger === 'mismatchSeen');
    expect(seen.length).toBeGreaterThan(0);
    for (const row of seen) expect(row.from).toEqual([row.to]); // from === to
    // The only ways a payable payment reaches UNDER_REVIEW: the INDEXER holding a matching-but-unsettleable
    // event, or the payment ENDING (system expiry / reconciler) after mismatches were seen.
    const intoReview = TRANSITIONS.filter(
      (t) =>
        t.to === 'UNDER_REVIEW' &&
        (t.from.includes('AWAITING_FUNDING') || t.from.includes('SETTLING')),
    ).map((t) => `${t.trigger}:${t.sources.join('+')}`);
    expect(intoReview.sort()).toEqual([
      'expire:system',
      'settlementBlocked:indexer',
      'txFailed:reconciler',
    ]);
  });

  it('the two submit rows target different statuses and both come from DRAFT', () => {
    const rows = TRANSITIONS.filter((t) => t.trigger === 'submit');
    expect(rows.map((r) => r.to).sort()).toEqual(['AWAITING_FUNDING', 'PENDING_APPROVAL']);
    for (const r of rows) expect(r.from).toEqual(['DRAFT']);
  });
});
