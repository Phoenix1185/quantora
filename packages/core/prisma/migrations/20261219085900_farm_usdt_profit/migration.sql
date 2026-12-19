ALTER TABLE "FarmState" ADD COLUMN "profitAccruedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
CREATE TABLE "FarmProfitClaim" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "idempotencyKey" TEXT NOT NULL,
  "dailyRate" DECIMAL(18,12) NOT NULL,
  "principalSnapshot" DECIMAL(36,18) NOT NULL,
  "profitAmount" DECIMAL(36,18) NOT NULL,
  "periodStart" TIMESTAMP(3) NOT NULL,
  "periodEnd" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FarmProfitClaim_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "FarmProfitClaim_idempotencyKey_key" ON "FarmProfitClaim"("idempotencyKey");
CREATE INDEX "FarmProfitClaim_userId_createdAt_idx" ON "FarmProfitClaim"("userId","createdAt");
ALTER TABLE "FarmProfitClaim" ADD CONSTRAINT "FarmProfitClaim_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
