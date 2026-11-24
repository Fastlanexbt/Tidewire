import hre from 'hardhat';
import { decodeErrorResult, getAddress, keccak256, parseEventLogs, toHex } from 'viem';
import type { Abi, Address, Hex, TransactionReceipt } from 'viem';

/** 1 QUSDC / MockUSDC in base units (6 decimals). */
export const ONE = 1_000_000n;

/** Deterministic non-zero bytes32 refs for tests. */
export const refOf = (label: string | number): Hex =>
  keccak256(toHex(`tidewire-test-ref-${label}`));

/** Deterministic fresh EOA-like addresses for recipients. */
export const addr = (n: number): Address =>
  getAddress(`0x${(n + 1).toString(16).padStart(40, '0')}`);

export const ZERO_ADDRESS: Address = '0x0000000000000000000000000000000000000000';
export const ZERO_BYTES32: Hex = `0x${'00'.repeat(32)}`;

/** The first account is the deployer/owner; the rest are named for readability. */
export async function deployFixture() {
  const wallets = await hre.viem.getWalletClients();
  const [owner, treasury, payer, merchant, recipient, stranger, newOwner, payer2] = wallets;
  if (
    !owner ||
    !treasury ||
    !payer ||
    !merchant ||
    !recipient ||
    !stranger ||
    !newOwner ||
    !payer2
  ) {
    throw new Error('Hardhat did not provide enough accounts');
  }
  const publicClient = await hre.viem.getPublicClient();

  const usdc = await hre.viem.deployContract('MockUSDC');
  // 50 bps collection fee, 0 bps payout fee: the production defaults (PRD D3).
  const router = await hre.viem.deployContract('TidewireRouter', [
    owner.account.address,
    treasury.account.address,
    50,
    0,
  ]);
  await router.write.setTokenAllowed([usdc.address, true]);

  // Fund and approve the payers. (Tests approve generously; the real app approves the exact amount.)
  for (const p of [payer, payer2]) {
    await usdc.write.mint([p.account.address, 10_000_000_000n * ONE]);
    await usdc.write.approve([router.address, 10_000_000_000n * ONE], { account: p.account });
  }

  return {
    owner,
    treasury,
    payer,
    payer2,
    merchant,
    recipient,
    stranger,
    newOwner,
    publicClient,
    usdc,
    router,
    wallets,
  };
}

export type Fixture = Awaited<ReturnType<typeof deployFixture>>;

function allErrorsAbi(): Abi {
  const names = ['TidewireRouter', 'MockUSDC'];
  return names.flatMap((n) => hre.artifacts.readArtifactSync(n).abi as Abi);
}

interface DecodedRevert {
  name: string;
  args: readonly unknown[];
}

/** Collects revert-data candidates (hex strings) from an error and its causes. */
function revertDataCandidates(error: unknown): Hex[] {
  const found: Hex[] = [];
  let current: unknown = error;
  for (let depth = 0; depth < 12 && current && typeof current === 'object'; depth++) {
    const obj = current as { data?: unknown; raw?: unknown; cause?: unknown };
    for (const v of [obj.data, obj.raw]) {
      if (typeof v === 'string' && v.startsWith('0x') && v.length >= 10) found.push(v as Hex);
      if (v && typeof v === 'object' && 'data' in (v as object)) {
        const inner = (v as { data?: unknown }).data;
        if (typeof inner === 'string' && inner.startsWith('0x')) found.push(inner as Hex);
      }
    }
    current = obj.cause;
  }
  return found;
}

/**
 * Runs `action`, expects it to revert, and returns the decoded custom error.
 * Works for the router's own errors and for bubbled OpenZeppelin errors (Ownable, Pausable, ERC20).
 */
export async function revertOf(action: () => Promise<unknown>): Promise<DecodedRevert> {
  try {
    await action();
  } catch (error) {
    const abi = allErrorsAbi();
    for (const data of revertDataCandidates(error)) {
      try {
        const decoded = decodeErrorResult({ abi, data });
        return { name: decoded.errorName, args: decoded.args ?? [] };
      } catch {
        // try the next candidate
      }
    }
    // Fallback: Hardhat puts "reverted with custom error 'Name(args)'" in the message.
    const message =
      error instanceof Error
        ? `${error.message}\n${String((error as { details?: string }).details ?? '')}`
        : String(error);
    const match = /custom error '(\w+)\(/.exec(message);
    if (match?.[1]) return { name: match[1], args: [] };
    throw new Error(
      `Reverted, but the custom error could not be decoded: ${message.slice(0, 300)}`,
    );
  }
  throw new Error('Expected the call to revert, but it succeeded');
}

/** Waits for a transaction and returns its receipt (asserting success). */
export async function mined(
  publicClient: Fixture['publicClient'],
  hash: Hex,
): Promise<TransactionReceipt> {
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  if (receipt.status !== 'success') throw new Error(`transaction ${hash} did not succeed`);
  return receipt;
}

/** Decodes events of one name from a receipt using an ABI. */
export function eventsOf<TAbi extends Abi>(
  abi: TAbi,
  receipt: TransactionReceipt,
  eventName: string,
) {
  return parseEventLogs({ abi, logs: receipt.logs, eventName: eventName as never }) as unknown as {
    eventName: string;
    args: Record<string, unknown>;
  }[];
}

/** Deterministic PRNG (mulberry32) so a failing randomized run can be reproduced from its seed. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
