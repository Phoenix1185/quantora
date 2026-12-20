ALTER TABLE "AdminUser" ADD COLUMN "totpSecretEncrypted" TEXT;
ALTER TABLE "AdminUser" ADD COLUMN "totpEnabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "AdminUser" ADD COLUMN "recoveryCodesHash" JSONB;
ALTER TABLE "AdminUser" ADD COLUMN "passwordChangedAt" TIMESTAMP(3);
CREATE TABLE "AdminPasskey" (
  "id" TEXT NOT NULL,
  "adminId" TEXT NOT NULL,
  "credentialId" TEXT NOT NULL,
  "publicKey" BYTEA NOT NULL,
  "counter" BIGINT NOT NULL DEFAULT 0,
  "transports" JSONB,
  "name" TEXT,
  "lastUsedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AdminPasskey_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AdminPasskey_credentialId_key" UNIQUE ("credentialId"),
  CONSTRAINT "AdminPasskey_adminId_fkey" FOREIGN KEY ("adminId") REFERENCES "AdminUser"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "AdminPasskey_adminId_idx" ON "AdminPasskey"("adminId");
