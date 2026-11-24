import type { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, uid } from '../src/testing';
import { createOrg, paymentData, randomAddress, randomRef } from './fixtures';

let db: PrismaClient;
beforeAll(() => {
  db = createTestDb();
});
afterAll(async () => {
  await db.$disconnect();
});

async function ledgerAccount(organizationId: string | null, side: 'DEBIT' | 'CREDIT' = 'DEBIT') {
  return db.ledgerAccount.create({
    data: { organizationId, code: uid('acct'), currency: 'QUSDC', normalSide: side },
  });
}

describe('CHECK constraints', () => {
  it('Payment amounts must be positive and fees non-negative', async () => {
    const org = await createOrg(db);
    await expect(
      db.payment.create({ data: paymentData(org.id, { amountUnits: '0' }) }),
    ).rejects.toThrow(/payment_amount_pos|check constraint/i);
    await expect(
      db.payment.create({ data: paymentData(org.id, { feeUnits: '-1' }) }),
    ).rejects.toThrow(/payment_amount_pos|check constraint/i);
    await expect(db.payment.create({ data: paymentData(org.id) })).resolves.toBeDefined();
  });

  it('Payment.quotedAmountUnits must be positive and can NEVER change after creation (trigger)', async () => {
    const org = await createOrg(db);
    await expect(
      db.payment.create({ data: paymentData(org.id, { quotedAmountUnits: '0' }) }),
    ).rejects.toThrow(/payment_quoted_pos|check constraint/i);

    const p = await db.payment.create({ data: paymentData(org.id) });
    await expect(
      db.payment.update({ where: { id: p.id }, data: { quotedAmountUnits: '999' } }),
    ).rejects.toThrow(/quotedAmountUnits is immutable/);
    await expect(
      db.$executeRaw`UPDATE "Payment" SET "quotedAmountUnits" = 1 WHERE id = ${p.id}`,
    ).rejects.toThrow(/immutable/);
    // ...while the amount the chain reported may be replaced (accept_as_settled), and writing the SAME quote is fine.
    await db.payment.update({
      where: { id: p.id },
      data: { amountUnits: '1234', quotedAmountUnits: '1000000' },
    });
    const after = await db.payment.findUniqueOrThrow({ where: { id: p.id } });
    expect(after.quotedAmountUnits.toString()).toBe('1000000');
    expect(after.amountUnits.toString()).toBe('1234');
  });

  it('UnmatchedIncoming is one row per chain event, and cannot orphan its payment, org or event', async () => {
    const org = await createOrg(db);
    const payment = await db.payment.create({ data: paymentData(org.id) });
    const ev = (n: number) =>
      db.chainEvent.create({
        data: {
          chainId: 31337,
          contract: randomAddress(),
          eventName: 'PaymentSettled',
          txHash: randomRef(),
          logIndex: n,
          blockNumber: 1n,
          blockTime: new Date(),
          ref: payment.ref,
          args: {},
        },
      });
    const [e1, e2] = await Promise.all([ev(0), ev(1)]);
    const row = (chainEventId: string) => ({
      organizationId: org.id,
      paymentId: payment.id,
      chainEventId,
      ref: payment.ref,
      chainId: 31337,
      tokenAddress: payment.tokenAddress,
      fromAddress: randomAddress(),
      toAddress: payment.beneficiaryAddress,
      amountUnits: '1',
      txHash: randomRef(),
      logIndex: 0,
      reason: 'settlement_mismatch',
    });
    await db.unmatchedIncoming.create({ data: row(e1.id) });
    await expect(db.unmatchedIncoming.create({ data: row(e1.id) })).rejects.toThrow(
      /Unique constraint/i,
    );
    await expect(db.unmatchedIncoming.create({ data: row(e2.id) })).resolves.toBeDefined();
    await expect(
      db.unmatchedIncoming.create({ data: { ...row('no-such-event') } }),
    ).rejects.toThrow(/Foreign key/i);
    await expect(db.chainEvent.delete({ where: { id: e1.id } })).rejects.toThrow(/Foreign key/i);
    await expect(db.organization.delete({ where: { id: org.id } })).rejects.toThrow();
  });

  it('LedgerEntry amount must be positive', async () => {
    const acct = await ledgerAccount(null);
    const tx = await db.ledgerTransaction.create({
      data: { idempotencyKey: uid('k'), description: 'x', occurredAt: new Date() },
    });
    await expect(
      db.ledgerEntry.create({
        data: {
          transactionId: tx.id,
          accountId: acct.id,
          side: 'DEBIT',
          amountUnits: '0',
          currency: 'QUSDC',
        },
      }),
    ).rejects.toThrow(/ledger_amount_pos|check constraint/i);
  });

  it('Invoice totals cannot be negative', async () => {
    const org = await createOrg(db);
    const customer = await db.customer.create({ data: { organizationId: org.id, name: 'c' } });
    const base = {
      organizationId: org.id,
      customerId: customer.id,
      issueDate: new Date(),
      dueDate: new Date(),
      subtotalUnits: '100',
      createdById: 'x',
    };
    await expect(
      db.invoice.create({
        data: { ...base, publicId: uid('p'), number: 'INV-1', totalUnits: '100', paidUnits: '-1' },
      }),
    ).rejects.toThrow(/invoice_totals|check constraint/i);
  });
});

describe('unique indexes', () => {
  it('allows only one receiving wallet per organization and chain', async () => {
    const org = await createOrg(db);
    const wallet = (chainId: number, isReceiving: boolean) =>
      db.wallet.create({
        data: {
          organizationId: org.id,
          chainId,
          address: randomAddress(),
          label: 'w',
          isReceiving,
        },
      });
    await wallet(31337, true);
    await expect(wallet(31337, true)).rejects.toThrow(/wallet_one_receiving|unique/i);
    await expect(wallet(31337, false)).resolves.toBeDefined(); // a non-receiving wallet is fine
    await expect(wallet(1990, true)).resolves.toBeDefined(); // a receiving wallet on another chain is fine
  });

  it('rejects a duplicate PLATFORM ledger account (NULL organization): the partial unique index', async () => {
    const code = uid('platform:dup');
    const make = () =>
      db.ledgerAccount.create({
        data: { organizationId: null, code, currency: 'QUSDC', normalSide: 'CREDIT' },
      });
    await make();
    await expect(make()).rejects.toThrow(/ledger_platform_account|unique/i);
  });

  it('rejects a duplicate organization ledger account', async () => {
    const org = await createOrg(db);
    const code = uid('org:dup');
    const make = () =>
      db.ledgerAccount.create({
        data: { organizationId: org.id, code, currency: 'QUSDC', normalSide: 'DEBIT' },
      });
    await make();
    await expect(make()).rejects.toThrow(/unique/i);
  });

  it('Payment.ref and Payment.mirrorOfId are unique', async () => {
    const org = await createOrg(db);
    const original = await db.payment.create({ data: paymentData(org.id) });
    await expect(
      db.payment.create({ data: paymentData(org.id, { ref: original.ref }) }),
    ).rejects.toThrow(/unique/i);

    const receiver = await createOrg(db);
    await db.payment.create({
      data: paymentData(receiver.id, { mirrorOfId: original.id, ref: randomRef() }),
    });
    await expect(
      db.payment.create({
        data: paymentData(receiver.id, { mirrorOfId: original.id, ref: randomRef() }),
      }),
    ).rejects.toThrow(/unique/i);
  });
});

describe('append-only tables', () => {
  it('forbids UPDATE and DELETE on LedgerEntry, LedgerTransaction, AuditLog and PaymentEvent', async () => {
    const org = await createOrg(db);
    const debit = await ledgerAccount(null, 'DEBIT');
    const credit = await ledgerAccount(null, 'CREDIT');
    const tx = await db.ledgerTransaction.create({
      data: {
        idempotencyKey: uid('k'),
        description: 'balanced',
        occurredAt: new Date(),
        entries: {
          create: [
            { accountId: debit.id, side: 'DEBIT', amountUnits: '10', currency: 'QUSDC' },
            { accountId: credit.id, side: 'CREDIT', amountUnits: '10', currency: 'QUSDC' },
          ],
        },
      },
      include: { entries: true },
    });
    const audit = await db.auditLog.create({
      data: {
        organizationId: org.id,
        actorType: 'system',
        action: 'test',
        targetType: 'X',
        targetId: 'y',
      },
    });
    const payment = await db.payment.create({ data: paymentData(org.id) });
    const event = await db.paymentEvent.create({
      data: { paymentId: payment.id, toStatus: 'AWAITING_FUNDING', source: 'SYSTEM' },
    });

    const entry = tx.entries[0]!;
    await expect(
      db.ledgerEntry.update({ where: { id: entry.id }, data: { amountUnits: '99' } }),
    ).rejects.toThrow(/append-only/i);
    await expect(db.ledgerEntry.delete({ where: { id: entry.id } })).rejects.toThrow(
      /append-only/i,
    );
    await expect(
      db.ledgerTransaction.update({ where: { id: tx.id }, data: { description: 'edited' } }),
    ).rejects.toThrow(/append-only/i);
    await expect(db.ledgerTransaction.delete({ where: { id: tx.id } })).rejects.toThrow(
      /append-only/i,
    );
    await expect(
      db.auditLog.update({ where: { id: audit.id }, data: { action: 'edited' } }),
    ).rejects.toThrow(/append-only/i);
    await expect(db.auditLog.delete({ where: { id: audit.id } })).rejects.toThrow(/append-only/i);
    await expect(
      db.paymentEvent.update({ where: { id: event.id }, data: { reason: 'edited' } }),
    ).rejects.toThrow(/append-only/i);
    await expect(db.paymentEvent.delete({ where: { id: event.id } })).rejects.toThrow(
      /append-only/i,
    );
  });
});

describe('double-entry balance trigger', () => {
  it('rejects an unbalanced ledger transaction when it commits', async () => {
    const debit = await ledgerAccount(null, 'DEBIT');
    const credit = await ledgerAccount(null, 'CREDIT');
    await expect(
      db.$transaction(async (tx) => {
        const t = await tx.ledgerTransaction.create({
          data: { idempotencyKey: uid('k'), description: 'unbalanced', occurredAt: new Date() },
        });
        await tx.ledgerEntry.create({
          data: {
            transactionId: t.id,
            accountId: debit.id,
            side: 'DEBIT',
            amountUnits: '100',
            currency: 'QUSDC',
          },
        });
        await tx.ledgerEntry.create({
          data: {
            transactionId: t.id,
            accountId: credit.id,
            side: 'CREDIT',
            amountUnits: '99',
            currency: 'QUSDC',
          },
        });
      }),
    ).rejects.toThrow(/unbalanced/i);
  });

  it('accepts a balanced transaction, even when entries are inserted one at a time inside it', async () => {
    const debit = await ledgerAccount(null, 'DEBIT');
    const credit = await ledgerAccount(null, 'CREDIT');
    const key = uid('k');
    await db.$transaction(async (tx) => {
      const t = await tx.ledgerTransaction.create({
        data: { idempotencyKey: key, description: 'balanced', occurredAt: new Date() },
      });
      await tx.ledgerEntry.create({
        data: {
          transactionId: t.id,
          accountId: debit.id,
          side: 'DEBIT',
          amountUnits: '100',
          currency: 'QUSDC',
        },
      });
      await tx.ledgerEntry.create({
        data: {
          transactionId: t.id,
          accountId: credit.id,
          side: 'CREDIT',
          amountUnits: '100',
          currency: 'QUSDC',
        },
      });
    });
    expect(await db.ledgerEntry.count({ where: { transaction: { idempotencyKey: key } } })).toBe(2);
  });

  it('LedgerTransaction.idempotencyKey is unique', async () => {
    const key = uid('k');
    await db.ledgerTransaction.create({
      data: { idempotencyKey: key, description: 'a', occurredAt: new Date() },
    });
    await expect(
      db.ledgerTransaction.create({
        data: { idempotencyKey: key, description: 'b', occurredAt: new Date() },
      }),
    ).rejects.toThrow(/unique/i);
  });
});

describe('cascade-vs-immutable resolution: organizations and payments are never hard-deleted', () => {
  it('an organization with payments cannot be deleted (Payment.organization is Restrict)', async () => {
    const org = await createOrg(db);
    await db.payment.create({ data: paymentData(org.id) });
    await expect(db.organization.delete({ where: { id: org.id } })).rejects.toThrow(
      /foreign key|constraint/i,
    );
  });

  it('an organization with audit logs or ledger accounts cannot be deleted', async () => {
    const withAudit = await createOrg(db);
    await db.auditLog.create({
      data: {
        organizationId: withAudit.id,
        actorType: 'system',
        action: 'a',
        targetType: 'Organization',
        targetId: withAudit.id,
      },
    });
    await expect(db.organization.delete({ where: { id: withAudit.id } })).rejects.toThrow(
      /foreign key|constraint|append-only/i,
    );

    const withAccount = await createOrg(db);
    await ledgerAccount(withAccount.id);
    await expect(db.organization.delete({ where: { id: withAccount.id } })).rejects.toThrow(
      /foreign key|constraint/i,
    );
  });

  it('a payment that has events cannot be deleted', async () => {
    const org = await createOrg(db);
    const payment = await db.payment.create({ data: paymentData(org.id) });
    await db.paymentEvent.create({
      data: { paymentId: payment.id, toStatus: 'AWAITING_FUNDING', source: 'SYSTEM' },
    });
    await expect(db.payment.delete({ where: { id: payment.id } })).rejects.toThrow(
      /foreign key|constraint|append-only/i,
    );
  });

  it('an empty organization can still be deleted (its wallets and customers cascade)', async () => {
    const org = await createOrg(db);
    await db.customer.create({ data: { organizationId: org.id, name: 'c' } });
    await expect(db.organization.delete({ where: { id: org.id } })).resolves.toBeDefined();
  });
});
