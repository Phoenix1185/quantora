CREATE TYPE "RiskEventStatus" AS ENUM ('OPEN', 'REVIEWED', 'DISMISSED', 'CONFIRMED');
CREATE TYPE "RiskSeverity" AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL');

CREATE TABLE "RiskEvent" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "type" TEXT NOT NULL,
  "severity" "RiskSeverity" NOT NULL,
  "score" INTEGER NOT NULL,
  "status" "RiskEventStatus" NOT NULL DEFAULT 'OPEN',
  "evidence" JSONB NOT NULL,
  "reviewNote" TEXT,
  "reviewedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "reviewedAt" TIMESTAMP(3),
  CONSTRAINT "RiskEvent_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AccessSignal" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "ipHash" TEXT,
  "userAgentHash" TEXT,
  "deviceHash" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AccessSignal_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "RiskEvent_status_severity_createdAt_idx" ON "RiskEvent"("status", "severity", "createdAt");
CREATE INDEX "RiskEvent_userId_createdAt_idx" ON "RiskEvent"("userId", "createdAt");
CREATE INDEX "RiskEvent_type_createdAt_idx" ON "RiskEvent"("type", "createdAt");
CREATE INDEX "AccessSignal_ipHash_createdAt_idx" ON "AccessSignal"("ipHash", "createdAt");
CREATE INDEX "AccessSignal_userAgentHash_createdAt_idx" ON "AccessSignal"("userAgentHash", "createdAt");
CREATE INDEX "AccessSignal_deviceHash_createdAt_idx" ON "AccessSignal"("deviceHash", "createdAt");
CREATE INDEX "AccessSignal_userId_createdAt_idx" ON "AccessSignal"("userId", "createdAt");

ALTER TABLE "RiskEvent" ADD CONSTRAINT "RiskEvent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AccessSignal" ADD CONSTRAINT "AccessSignal_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
