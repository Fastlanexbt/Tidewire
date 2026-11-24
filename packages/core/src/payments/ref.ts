import { randomBytes } from 'node:crypto';
import { encodeAbiParameters, keccak256 } from 'viem';
import type { Hex } from 'viem';

/** A fresh on-chain `ref`: 0x + 32 random bytes (PAYMENT_ENGINE.md §2). Meaningless to outsiders. */
export function newRef(): Hex {
  return `0x${randomBytes(32).toString('hex')}`;
}

/**
 * The ref of the receiver-side MIRROR payment record: keccak256(abi.encode(ref, "mirror")) (approved
 * 24 Nov 2026). Derived, unique, and never used on chain; it only satisfies Payment.ref @unique.
 */
export function mirrorRef(ref: string): Hex {
  return keccak256(
    encodeAbiParameters([{ type: 'bytes32' }, { type: 'string' }], [ref as Hex, 'mirror']),
  );
}

export const isBytes32 = (value: string): boolean => /^0x[0-9a-fA-F]{64}$/.test(value);
