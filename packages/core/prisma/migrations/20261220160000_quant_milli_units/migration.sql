-- QUANT fixed-point migration: one stored unit is 0.001 QUANT.
-- Existing production values were whole QUANT, so multiply only legacy QUANT columns.
UPDATE "Account" SET balance = balance * 1000;
ALTER TABLE "LedgerPosting" DISABLE TRIGGER USER;
UPDATE "LedgerPosting" SET delta = delta * 1000, "balanceAfter" = "balanceAfter" * 1000;
ALTER TABLE "LedgerPosting" ENABLE TRIGGER USER;
UPDATE "FarmState" SET "totalClaimed" = "totalClaimed" * 1000;
UPDATE "FarmClaim" SET amount = amount * 1000;
UPDATE "Referral" SET points = points * 1000;
UPDATE "Task" SET reward = reward * 1000, budget = CASE WHEN budget IS NULL THEN NULL ELSE budget * 1000 END, "awardedPoints" = "awardedPoints" * 1000;
UPDATE "GiftCampaign" SET reward = reward * 1000, "totalBudget" = CASE WHEN "totalBudget" IS NULL THEN NULL ELSE "totalBudget" * 1000 END, "claimedPoints" = "claimedPoints" * 1000;
UPDATE "GiftClaim" SET points = points * 1000;
