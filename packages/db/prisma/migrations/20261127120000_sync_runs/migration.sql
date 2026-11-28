-- Serverless sync (Vercel Hobby, no always-on worker): the lock the sync takes, and a short log of its runs.
-- Both tables are small and operational; neither holds payment truth (that stays in the ledger and the events).

-- CreateTable
CREATE TABLE "SyncLock" (
    "id" TEXT NOT NULL,
    "lockedUntil" TIMESTAMP(3),
    "lockedBy" TEXT,
    "lastStartedAt" TIMESTAMP(3),
    "lastFinishedAt" TIMESTAMP(3),
    "lastOkAt" TIMESTAMP(3),
    "lastHousekeepingAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SyncLock_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SyncRun" (
    "id" TEXT NOT NULL,
    "chainId" INTEGER NOT NULL,
    "trigger" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "durationMs" INTEGER NOT NULL,
    "ok" BOOLEAN NOT NULL,
    "blocksProcessed" BIGINT NOT NULL DEFAULT 0,
    "eventsApplied" INTEGER NOT NULL DEFAULT 0,
    "headBlock" BIGINT,
    "cursorBlock" BIGINT,
    "periodic" JSONB,
    "error" TEXT,

    CONSTRAINT "SyncRun_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SyncRun_startedAt_idx" ON "SyncRun"("startedAt");
