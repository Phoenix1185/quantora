CREATE TABLE "AdminWebAuthnChallenge" (
  "id" TEXT NOT NULL,
  "challenge" TEXT NOT NULL,
  "adminId" TEXT,
  "kind" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "usedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AdminWebAuthnChallenge_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AdminWebAuthnChallenge_challenge_key" UNIQUE ("challenge")
);
CREATE INDEX "AdminWebAuthnChallenge_adminId_kind_expiresAt_idx" ON "AdminWebAuthnChallenge"("adminId", "kind", "expiresAt");
CREATE INDEX "AdminWebAuthnChallenge_expiresAt_idx" ON "AdminWebAuthnChallenge"("expiresAt");
