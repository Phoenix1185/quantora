-- Additive financial controls; existing records retain current behavior.
CREATE TYPE "UsdtDepositStatus" AS ENUM ('CONFIRMED','BELOW_MINIMUM','OVER_MAXIMUM_REVIEW');
ALTER TABLE "UsdtDeposit" ADD COLUMN "status" "UsdtDepositStatus" NOT NULL DEFAULT 'CONFIRMED';
ALTER TABLE "UsdtDeposit" ADD COLUMN "reviewRequired" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "UsdtDeposit" ADD COLUMN "reviewReason" TEXT;
ALTER TABLE "UsdtDeposit" ADD COLUMN "creditedAt" TIMESTAMP(3);
ALTER TABLE "UsdtWithdrawalRequest" ADD COLUMN "feeAmount" DECIMAL(36,18) NOT NULL DEFAULT 0;
ALTER TABLE "UsdtWithdrawalRequest" ADD COLUMN "debitAmount" DECIMAL(36,18) NOT NULL DEFAULT 0;
UPDATE "UsdtWithdrawalRequest" SET "debitAmount" = "amount" WHERE "debitAmount" = 0;
