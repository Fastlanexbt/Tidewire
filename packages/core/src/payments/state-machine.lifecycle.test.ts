import type { PrismaClient } from '@tidewire/db';
import { decimalToBigInt } from '@tidewire/db';
import { createTestDb } from '@tidewire/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Actor } from '../context';
import { InvalidTransitionError, NotFoundError, ValidationError } from '../errors';
import { as, createOrgFixture, makeCtx, newPayment, randomTxHash } from '../testing';
import type { OrgFixture } from '../testing';
import { transition } from './state-machine';
import { createPayment } from './state-machine-writes';

let db: PrismaClient;
let team: OrgFixture; // owner, admin, finance, viewer; approval threshold 500.00
let solo: OrgFixture; // a single member, threshold set
let other: OrgFixture;
const THRESHOLD = 500_000_000n; // 500.00

const user = (
  f: OrgFixture,
  label: string,
  role: 'OWNER' | 'ADMIN' | 'FINANCE' | 'VIEWER',
): Actor => ({ kind: 'user', userId: f.userIds[label] as string, role });

beforeAll(async () => {
  db = createTestDb();
  [team, solo, other] = await Promise.all([
    createOrgFixture(db, {
      members: { owner: 'OWNER', admin: 'ADMIN', finance: 'FINANCE', viewer: 'VIEWER' },
      approvalThreshold: THRESHOLD,
    }),
    createOrgFixture(db, { members: { only: 'OWNER' }, approvalThreshold: THRESHOLD }),
    createOrgFixture(db, { members: { owner: 'OWNER' } }),
  ]);
});
afterAll(async () => {
  await db.$disconnect();
});

/** A payout created by the team's FINANCE user (the requester), above or below the threshold. */
const payout = (base: ReturnType<typeof makeCtx>, over: 'above' | 'below' | 'equal' = 'above') =>
  newPayment(base, team.orgId, {
    direction: 'OUT',
    kind: 'PAYOUT',
    initialStatus: 'DRAFT',
    feeBps: 0,
    amountUnits: over === 'equal' ? THRESHOLD : over === 'above' ? 600_000_000n : 100_000_000n,
  });

const financeCtx = () => makeCtx(db, user(team, 'finance', 'FINANCE'), team.orgId);

describe.concurrent('createPayment', () => {
  it('creates a payment with its first PaymentEvent, the quoted fee and net (IN: net = amount − fee)', async () => {
    const base = makeCtx(db, { kind: 'public' }, team.orgId);
    const p = await newPayment(base, team.orgId, { amountUnits: 1_250_500_000n, feeBps: 50 });
    expect(p.status).toBe('AWAITING_FUNDING');
    expect(decimalToBigInt(p.feeUnits)).toBe(6_252_500n);
    expect(decimalToBigInt(p.netUnits)).toBe(1_250_500_000n - 6_252_500n);
    expect(p.ref).toMatch(/^0x[0-9a-f]{64}$/);
    const events = await db.paymentEvent.findMany({ where: { paymentId: p.id } });
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      fromStatus: null,
      toStatus: 'AWAITING_FUNDING',
      source: 'USER',
    });
  });

  it('OUT: the fee is on top (net = amount + fee), DRAFT has no expiry, AWAITING_FUNDING gets a default', async () => {
    const base = financeCtx();
    const draft = await newPayment(base, team.orgId, {
      direction: 'OUT',
      kind: 'PAYOUT',
      initialStatus: 'DRAFT',
      feeBps: 100,
      amountUnits: 1_000_000_000n,
    });
    expect(decimalToBigInt(draft.feeUnits)).toBe(10_000_000n);
    expect(decimalToBigInt(draft.netUnits)).toBe(1_010_000_000n);
    expect(draft.expiresAt).toBeNull();
    expect(draft.createdById).toBe(team.userIds.finance);
    const intent = await newPayment(base, team.orgId, { initialStatus: 'AWAITING_FUNDING' });
    expect(intent.expiresAt?.getTime()).toBe(base.clock.now().getTime() + 30 * 60_000); // IN: 30 minutes
    const outIntent = await newPayment(base, team.orgId, {
      direction: 'OUT',
      kind: 'PAYOUT',
      initialStatus: 'AWAITING_FUNDING',
    });
    expect(outIntent.expiresAt?.getTime()).toBe(base.clock.now().getTime() + 24 * 3_600_000); // OUT: 24 hours
  });

  it('writes an audit row for a signed-in user, none for a public payer', async () => {
    const asUser = financeCtx();
    const p = await newPayment(asUser, team.orgId, {
      initialStatus: 'DRAFT',
      direction: 'OUT',
      kind: 'PAYOUT',
    });
    const audit = await db.auditLog.findMany({ where: { targetType: 'Payment', targetId: p.id } });
    expect(audit.map((a) => a.action)).toEqual(['payment.create']);
    expect(audit[0]?.actorUserId).toBe(team.userIds.finance);
    const pub = await newPayment(makeCtx(db, { kind: 'public' }, team.orgId), team.orgId);
    expect(await db.auditLog.count({ where: { targetId: pub.id } })).toBe(0);
  });

  it('rejects a zero amount, a kind that does not fit the direction, and another organization', async () => {
    const base = financeCtx();
    await expect(newPayment(base, team.orgId, { amountUnits: 0n })).rejects.toThrow(
      ValidationError,
    );
    await expect(newPayment(base, team.orgId, { direction: 'IN', kind: 'PAYOUT' })).rejects.toThrow(
      ValidationError,
    );
    await expect(
      newPayment(base, team.orgId, { direction: 'OUT', kind: 'INVOICE' }),
    ).rejects.toThrow(ValidationError);
    await expect(newPayment(base, other.orgId)).rejects.toThrow(NotFoundError); // a user cannot create in someone else's org
  });
});

describe.concurrent('submit and approval', () => {
  it('above the threshold: DRAFT → PENDING_APPROVAL and an Approval is requested', async () => {
    const base = financeCtx();
    const p = await payout(base, 'above');
    const r = await transition(base.ctx, p.id, 'submit');
    expect(r.to).toBe('PENDING_APPROVAL');
    const approvals = await db.approval.findMany({ where: { paymentId: p.id } });
    expect(approvals).toHaveLength(1);
    expect(approvals[0]).toMatchObject({
      decision: 'PENDING',
      requestedById: team.userIds.finance,
      organizationId: team.orgId,
    });
  });

  it('the threshold itself needs approval (>=), one unit below does not', async () => {
    const base = financeCtx();
    expect((await transition(base.ctx, (await payout(base, 'equal')).id, 'submit')).to).toBe(
      'PENDING_APPROVAL',
    );
    const below = await newPayment(base, team.orgId, {
      direction: 'OUT',
      kind: 'PAYOUT',
      initialStatus: 'DRAFT',
      feeBps: 0,
      amountUnits: THRESHOLD - 1n,
    });
    expect((await transition(base.ctx, below.id, 'submit')).to).toBe('AWAITING_FUNDING');
  });

  it('below the threshold: straight to AWAITING_FUNDING with a 24h expiry', async () => {
    const base = financeCtx();
    const r = await transition(base.ctx, (await payout(base, 'below')).id, 'submit');
    expect(r.to).toBe('AWAITING_FUNDING');
    expect(r.payment.expiresAt?.getTime()).toBe(base.clock.now().getTime() + 24 * 3_600_000);
  });

  it('a single-member organization never needs approval (nobody else could approve)', async () => {
    const base = makeCtx(db, user(solo, 'only', 'OWNER'), solo.orgId);
    const p = await newPayment(base, solo.orgId, {
      direction: 'OUT',
      kind: 'PAYOUT',
      initialStatus: 'DRAFT',
      feeBps: 0,
      amountUnits: 900_000_000n,
    });
    expect((await transition(base.ctx, p.id, 'submit')).to).toBe('AWAITING_FUNDING');
  });

  it('an organization with no threshold never needs approval', async () => {
    const base = makeCtx(db, user(other, 'owner', 'OWNER'), other.orgId);
    const p = await newPayment(base, other.orgId, {
      direction: 'OUT',
      kind: 'PAYOUT',
      initialStatus: 'DRAFT',
      amountUnits: 9_000_000_000n,
    });
    expect((await transition(base.ctx, p.id, 'submit')).to).toBe('AWAITING_FUNDING');
  });

  it('a second OWNER or ADMIN approves: → AWAITING_FUNDING, and the Approval records who decided', async () => {
    for (const [label, role] of [
      ['owner', 'OWNER'],
      ['admin', 'ADMIN'],
    ] as const) {
      const base = financeCtx();
      const p = await payout(base);
      await transition(base.ctx, p.id, 'submit');
      const r = await transition(as(base, user(team, label, role)), p.id, 'approve', {
        comment: 'looks right',
      });
      expect(r.to).toBe('AWAITING_FUNDING');
      const a = await db.approval.findFirstOrThrow({ where: { paymentId: p.id } });
      expect(a).toMatchObject({
        decision: 'APPROVED',
        decidedById: team.userIds[label],
        comment: 'looks right',
      });
      expect(a.decidedAt).not.toBeNull();
    }
  });

  it('the requester can NEVER approve their own payout, even as OWNER', async () => {
    const base = makeCtx(db, user(team, 'owner', 'OWNER'), team.orgId);
    const p = await payout(base); // created by the owner
    await transition(base.ctx, p.id, 'submit');
    await expect(transition(base.ctx, p.id, 'approve')).rejects.toThrow(/self_approval/);
    await expect(transition(base.ctx, p.id, 'reject')).rejects.toThrow(/self_approval/);
    expect((await db.payment.findUniqueOrThrow({ where: { id: p.id } })).status).toBe(
      'PENDING_APPROVAL',
    );
  });

  it('FINANCE, VIEWER and non-member actors cannot approve', async () => {
    const base = financeCtx();
    const p = await payout(base);
    await transition(base.ctx, p.id, 'submit');
    await expect(
      transition(as(base, user(team, 'finance', 'FINANCE')), p.id, 'approve'),
    ).rejects.toThrow(/self_approval|no_permission/);
    await expect(
      transition(as(base, user(team, 'viewer', 'VIEWER')), p.id, 'approve'),
    ).rejects.toThrow(/no_permission/);
    await expect(transition(as(base, { kind: 'system' }), p.id, 'approve')).rejects.toThrow(
      InvalidTransitionError,
    );
    await expect(transition(as(base, { kind: 'indexer' }), p.id, 'approve')).rejects.toThrow(
      InvalidTransitionError,
    );
    await expect(transition(as(base, { kind: 'public' }), p.id, 'approve')).rejects.toThrow(
      InvalidTransitionError,
    );
  });

  it('reject → CANCELLED, with the comment on the Approval and in the PaymentEvent', async () => {
    const base = financeCtx();
    const p = await payout(base);
    await transition(base.ctx, p.id, 'submit');
    const r = await transition(as(base, user(team, 'owner', 'OWNER')), p.id, 'reject', {
      comment: 'wrong wallet',
    });
    expect(r.to).toBe('CANCELLED');
    expect((await db.approval.findFirstOrThrow({ where: { paymentId: p.id } })).decision).toBe(
      'REJECTED',
    );
    const last = await db.paymentEvent.findFirstOrThrow({
      where: { paymentId: p.id, toStatus: 'CANCELLED' },
    });
    expect(last.reason).toBe('wrong wallet');
  });

  it('cancel works from DRAFT, PENDING_APPROVAL and AWAITING_FUNDING, but not once SETTLING', async () => {
    const base = financeCtx();
    const fromDraft = await payout(base);
    expect((await transition(base.ctx, fromDraft.id, 'cancel')).to).toBe('CANCELLED');
    const fromPending = await payout(base);
    await transition(base.ctx, fromPending.id, 'submit');
    expect((await transition(base.ctx, fromPending.id, 'cancel')).to).toBe('CANCELLED');
    const fromAwaiting = await newPayment(base, team.orgId);
    expect((await transition(base.ctx, fromAwaiting.id, 'cancel')).to).toBe('CANCELLED');
    const settling = await newPayment(base, team.orgId);
    await transition(base.ctx, settling.id, 'reportTx', { txHash: randomTxHash() });
    await expect(transition(base.ctx, settling.id, 'cancel')).rejects.toThrow(
      InvalidTransitionError,
    );
  });
});

describe.concurrent('funding, expiry and failure', () => {
  it('reportTx → SETTLING: records the hash, and queues a reconcile job 60 s later (never trusts it further)', async () => {
    const base = financeCtx();
    const p = await newPayment(base, team.orgId);
    const hash = randomTxHash();
    const r = await transition(base.ctx, p.id, 'reportTx', { txHash: hash });
    expect(r.to).toBe('SETTLING');
    expect(r.payment.txHash).toBe(hash);
    expect(r.payment.submittedAt).not.toBeNull();
    expect(base.jobs.named('reconcile-payment')).toEqual([
      {
        name: 'reconcile-payment',
        data: { paymentId: p.id },
        singletonKey: `reconcile:${p.id}`,
        startAfterSeconds: 60,
      },
    ]);
  });

  it('rejects a malformed hash, and a second report', async () => {
    const base = financeCtx();
    const p = await newPayment(base, team.orgId);
    for (const bad of [undefined, '', '0x123', 'not-a-hash', `0x${'zz'.repeat(32)}`]) {
      await expect(transition(base.ctx, p.id, 'reportTx', { txHash: bad })).rejects.toThrow(
        /bad_tx_hash/,
      );
    }
    await transition(base.ctx, p.id, 'reportTx', { txHash: randomTxHash() });
    await expect(
      transition(base.ctx, p.id, 'reportTx', { txHash: randomTxHash() }),
    ).rejects.toThrow(InvalidTransitionError);
  });

  it('a PUBLIC payer must present the payment ref (the bearer secret)', async () => {
    const owner = makeCtx(db, { kind: 'public' }, team.orgId);
    const p = await newPayment(owner, team.orgId);
    await expect(
      transition(owner.ctx, p.id, 'reportTx', { txHash: randomTxHash() }),
    ).rejects.toThrow(/bad_ref/);
    await expect(
      transition(owner.ctx, p.id, 'reportTx', {
        txHash: randomTxHash(),
        ref: `0x${'00'.repeat(32)}`,
      }),
    ).rejects.toThrow(/bad_ref/);
    const r = await transition(owner.ctx, p.id, 'reportTx', { txHash: randomTxHash(), ref: p.ref });
    expect(r.to).toBe('SETTLING');
    const event = await db.paymentEvent.findFirstOrThrow({
      where: { paymentId: p.id, toStatus: 'SETTLING' },
    });
    expect(event.source).toBe('USER');
    expect(event.data).toMatchObject({ public: true });
  });

  it('expire: refused before the deadline, applied after it, and only by the system', async () => {
    const base = financeCtx();
    const p = await newPayment(base, team.orgId); // 30 min expiry
    const system = as(base, { kind: 'system' });
    await expect(transition(system, p.id, 'expire')).rejects.toThrow(/not_expired/);
    base.clock.advance(29 * 60_000);
    await expect(transition(system, p.id, 'expire')).rejects.toThrow(/not_expired/);
    base.clock.advance(2 * 60_000);
    await expect(transition(base.ctx, p.id, 'expire')).rejects.toThrow(InvalidTransitionError); // a user cannot expire it
    const r = await transition(system, p.id, 'expire');
    expect(r.to).toBe('EXPIRED');
    expect(r.payment.failureCode).toBe('intent_expired');
  });

  it('txFailed: only the reconciler, only from SETTLING, only with a known reason', async () => {
    const base = financeCtx();
    const p = await newPayment(base, team.orgId);
    const reconciler = as(base, { kind: 'reconciler' });
    await expect(transition(reconciler, p.id, 'txFailed', { reason: 'reverted' })).rejects.toThrow(
      InvalidTransitionError,
    ); // not SETTLING yet
    await transition(base.ctx, p.id, 'reportTx', { txHash: randomTxHash() });
    await expect(transition(base.ctx, p.id, 'txFailed', { reason: 'reverted' })).rejects.toThrow(
      InvalidTransitionError,
    ); // a user cannot
    await expect(transition(reconciler, p.id, 'txFailed', { reason: 'because' })).rejects.toThrow(
      /bad_reason/,
    );
    const r = await transition(reconciler, p.id, 'txFailed', { reason: 'tx_not_found' });
    expect(r.to).toBe('FAILED');
    expect(r.payment).toMatchObject({ failureCode: 'tx_not_found' });
  });
});

describe.concurrent('the trail: events, audit, outbox, tenancy', () => {
  it('every transition appends a PaymentEvent (from → to, source) and enqueues one notify job in the same transaction', async () => {
    const base = financeCtx();
    const p = await payout(base);
    await transition(base.ctx, p.id, 'submit');
    await transition(as(base, user(team, 'owner', 'OWNER')), p.id, 'approve');
    const events = await db.paymentEvent.findMany({
      where: { paymentId: p.id },
      orderBy: { createdAt: 'asc' },
    });
    expect(events.map((e) => `${e.fromStatus ?? 'null'}>${e.toStatus}:${e.source}`)).toEqual([
      'null>DRAFT:USER',
      'DRAFT>PENDING_APPROVAL:USER',
      'PENDING_APPROVAL>AWAITING_FUNDING:USER',
    ]);
    expect(base.jobs.named('notify').map((j) => j.singletonKey)).toEqual([
      `payment:${p.id}:PENDING_APPROVAL`,
      `payment:${p.id}:AWAITING_FUNDING`,
    ]);
  });

  it('user and admin actions are audited (with who); system actions are not', async () => {
    const base = financeCtx();
    const p = await newPayment(base, team.orgId);
    await transition(base.ctx, p.id, 'cancel');
    const audit = await db.auditLog.findMany({
      where: { targetId: p.id, action: 'payment.cancel' },
    });
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      organizationId: team.orgId,
      actorType: 'user',
      actorUserId: team.userIds.finance,
    });
    const p2 = await newPayment(base, team.orgId);
    base.clock.advance(31 * 60_000);
    await transition(as(base, { kind: 'system' }), p2.id, 'expire');
    expect(await db.auditLog.count({ where: { targetId: p2.id, action: 'payment.expire' } })).toBe(
      0,
    );
  });

  it('a refused transition leaves nothing behind: no event, no audit row, no job, status unchanged', async () => {
    const base = financeCtx();
    const p = await newPayment(base, team.orgId);
    const before = {
      events: await db.paymentEvent.count({ where: { paymentId: p.id } }),
      jobs: base.jobs.jobs.length,
    };
    await expect(transition(base.ctx, p.id, 'reportTx', { txHash: 'nope' })).rejects.toThrow();
    expect(await db.paymentEvent.count({ where: { paymentId: p.id } })).toBe(before.events);
    expect(await db.auditLog.count({ where: { targetId: p.id, action: 'payment.reportTx' } })).toBe(
      0,
    );
    expect(base.jobs.jobs.length).toBe(before.jobs);
    expect((await db.payment.findUniqueOrThrow({ where: { id: p.id } })).status).toBe(
      'AWAITING_FUNDING',
    );
  });

  it('tenant isolation: another organization (or a stranger) gets "not found", never a hint the payment exists', async () => {
    const base = financeCtx();
    const p = await newPayment(base, team.orgId);
    const intruder = makeCtx(db, user(other, 'owner', 'OWNER'), other.orgId);
    await expect(transition(intruder.ctx, p.id, 'cancel')).rejects.toThrow(NotFoundError);
    await expect(
      transition(makeCtx(db, { kind: 'public' }, other.orgId).ctx, p.id, 'reportTx', {
        txHash: randomTxHash(),
        ref: p.ref,
      }),
    ).rejects.toThrow(NotFoundError);
    await expect(transition(base.ctx, 'no-such-payment', 'cancel')).rejects.toThrow(NotFoundError);
    expect((await db.payment.findUniqueOrThrow({ where: { id: p.id } })).status).toBe(
      'AWAITING_FUNDING',
    );
  });

  it('representative disallowed transitions all throw InvalidTransitionError', async () => {
    const base = financeCtx();
    const p = await newPayment(base, team.orgId);
    const system = as(base, { kind: 'system' });
    for (const [trigger, ctx] of [
      ['complete', system], // not SETTLED_ON_CHAIN
      ['approve', as(base, user(team, 'owner', 'OWNER'))], // not PENDING_APPROVAL
      ['submit', base.ctx], // not DRAFT
      ['adminAccept', as(base, { kind: 'admin', userId: 'a' })], // not UNDER_REVIEW
      ['txFailed', as(base, { kind: 'reconciler' })], // not SETTLING
    ] as const) {
      await expect(
        transition(ctx, p.id, trigger, { reason: 'x'.repeat(5) }),
        trigger,
      ).rejects.toThrow(InvalidTransitionError);
    }
    expect((await db.payment.findUniqueOrThrow({ where: { id: p.id } })).status).toBe(
      'AWAITING_FUNDING',
    );
  });

  it('createPayment is the only way in: it needs an org context matching the payment', async () => {
    const wrongOrg = makeCtx(db, { kind: 'public' }, other.orgId);
    await expect(
      createPayment(wrongOrg.ctx, {
        organizationId: team.orgId,
        direction: 'IN',
        kind: 'INVOICE',
        initialStatus: 'AWAITING_FUNDING',
        chainId: 31337,
        tokenAddress: '0x5FbDB2315678afecb367f032d93F642f64180aa3',
        tokenSymbol: 'mQUSDC',
        tokenDecimals: 6,
        amountUnits: 1n,
        feeBps: 0,
        beneficiaryAddress: '0x70997970C51812dc3A010C7d01b50e0d17dc79C8',
      }),
    ).rejects.toThrow(NotFoundError);
  });
});
