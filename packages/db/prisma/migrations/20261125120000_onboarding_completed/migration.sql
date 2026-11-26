-- M5: when a person pressed "Continue" or "Skip for now" on the wallet step of onboarding. A linked wallet also
-- counts as finished onboarding (decided in code), so this column only records a deliberate skip.

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "onboardingCompletedAt" TIMESTAMP(3);
