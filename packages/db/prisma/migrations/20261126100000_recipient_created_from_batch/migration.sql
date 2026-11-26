-- M9: a recipient created automatically from an unknown wallet in a batch upload is flagged, so it can be told apart
-- from one the person added by hand (API_SPECIFICATION §8).

-- AlterTable
ALTER TABLE "Recipient" ADD COLUMN     "createdFromBatch" BOOLEAN NOT NULL DEFAULT false;
