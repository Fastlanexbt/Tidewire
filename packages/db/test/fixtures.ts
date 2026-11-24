import { randomBytes } from 'node:crypto';
import type { Prisma, PrismaClient } from '@prisma/client';
import { uid } from '../src/testing';

/** A random bytes32 hex string, like the on-chain `ref`. */
export const randomRef = (): string => `0x${randomBytes(32).toString('hex')}`;

/** A random EIP-55-looking address (lowercase hex is fine for these constraint tests). */
export const randomAddress = (): string => `0x${randomBytes(20).toString('hex')}`;

export async function createOrg(db: PrismaClient, name = 'Test Org') {
  return db.organization.create({ data: { name, slug: uid('org') } });
}

export async function createUser(db: PrismaClient) {
  const id = uid('user');
  return db.user.create({ data: { email: `${id}@tidewire.test`, name: id } });
}

/** Minimal valid Payment row data. Override fields per test. */
export function paymentData(
  organizationId: string,
  overrides: Partial<Prisma.PaymentUncheckedCreateInput> = {},
): Prisma.PaymentUncheckedCreateInput {
  return {
    organizationId,
    direction: 'IN',
    kind: 'INVOICE',
    status: 'AWAITING_FUNDING',
    ref: randomRef(),
    chainId: 31337,
    tokenAddress: randomAddress(),
    tokenSymbol: 'mQUSDC',
    tokenDecimals: 6,
    quotedAmountUnits: '1000000',
    amountUnits: '1000000',
    feeUnits: '5000',
    netUnits: '995000',
    feeBpsQuoted: 50,
    beneficiaryAddress: randomAddress(),
    ...overrides,
  };
}
