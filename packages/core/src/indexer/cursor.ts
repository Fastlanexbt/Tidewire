import type { DbClient } from '@tidewire/db';

/**
 * The indexer's cursor (SYSTEM_ARCHITECTURE.md §6): the last block of one router contract that has been fully
 * processed. It only ever moves forward, and the worker advances it in the SAME database transaction that applied
 * the events of those blocks, so a crash can never leave events applied without the cursor (or the cursor ahead of
 * events that were not applied). Replaying a block range is safe because every event is idempotent.
 */

export const cursorId = (chainId: number, contract: string): string =>
  `${chainId}:${contract.toLowerCase()}`;

export async function readCursor(
  db: DbClient,
  chainId: number,
  contract: string,
): Promise<bigint | null> {
  const row = await db.chainCursor.findUnique({ where: { id: cursorId(chainId, contract) } });
  return row ? row.lastBlock : null;
}

/** Moves the cursor to `lastBlock` (creating it if needed); a lower value than the stored one is ignored. */
export async function advanceCursor(
  db: DbClient,
  input: { chainId: number; contract: string; lastBlock: bigint },
): Promise<void> {
  const id = cursorId(input.chainId, input.contract);
  const existing = await db.chainCursor.findUnique({ where: { id } });
  if (!existing) {
    await db.chainCursor.create({
      data: {
        id,
        chainId: input.chainId,
        contract: input.contract.toLowerCase(),
        lastBlock: input.lastBlock,
      },
    });
    return;
  }
  if (input.lastBlock > existing.lastBlock) {
    await db.chainCursor.update({ where: { id }, data: { lastBlock: input.lastBlock } });
  }
}

/**
 * Sets the cursor to exactly `lastBlock`, even backwards. Only for the case where the chain itself went backwards
 * (a local Hardhat node restarted with the same addresses): the normal path is `advanceCursor`, which never moves back.
 */
export async function resetCursor(
  db: DbClient,
  input: { chainId: number; contract: string; lastBlock: bigint },
): Promise<void> {
  const id = cursorId(input.chainId, input.contract);
  await db.chainCursor.upsert({
    where: { id },
    create: {
      id,
      chainId: input.chainId,
      contract: input.contract.toLowerCase(),
      lastBlock: input.lastBlock,
    },
    update: { lastBlock: input.lastBlock },
  });
}
