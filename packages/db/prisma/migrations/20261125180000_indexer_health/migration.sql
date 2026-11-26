-- M6: what the worker's indexer reports about itself (lastBlock, head, lag, lastTickAt). /api/health reads it.
-- One row per chain.

-- CreateTable
CREATE TABLE "IndexerHealth" (
    "id" TEXT NOT NULL,
    "chainId" INTEGER NOT NULL,
    "lastBlock" BIGINT NOT NULL,
    "head" BIGINT NOT NULL,
    "lag" BIGINT NOT NULL,
    "lastTickAt" TIMESTAMP(3) NOT NULL,
    "lastError" TEXT,
    "lastErrorAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "IndexerHealth_pkey" PRIMARY KEY ("id")
);