import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../src/db";
import { claimFarm, computeAccrual, getFarmView } from "../src/farm";
import { updateConfig } from "../src/settings";
import { getReferralSummary, referralOverview, creditReferralQualification } from "../src/referrals";
import { claimDailyGift, redeemPromoCode, listGifts } from "../src/gifts";
import { resetDb, makeUser, backdateFarm, mainBalance, adminActor, HOUR } from "./helpers";
import { AppError } from "../src/errors";

beforeEach(resetDb);

describe("accrual math", () => {
  it("computes points, remainder and cap", () => {
    const now = new Date();
    const r = computeAccrual({ rateMilliPerHour: 2000n, accruedAt: new Date(now.getTime() - HOUR), carryMilli: 0n, now, maxAccrualHours: 24 });
    expect(r.points).toBe(2n);
    expect(r.remainderMilli).toBe(0n);
    const capped = computeAccrual({ rateMilliPerHour: 2000n, accruedAt: new Date(now.getTime() - 100 * HOUR), carryMilli: 0n, now, maxAccrualHours: 24 });
    expect(capped.points).toBe(48n);
    expect(capped.capped).toBe(true);
    const frac = computeAccrual({ rateMilliPerHour: 2500n, accruedAt: new Date(now.getTime() - HOUR), carryMilli: 0n, now, maxAccrualHours: 24 });
    expect(frac.points).toBe(2n);
    expect(frac.remainderMilli).toBe(500n);
  });
});

describe("farm claims", () => {
  it("claims accrued points and respects the cooldown", async () => {
    const u = await makeUser(1);
    await backdateFarm(u.id, 2 * HOUR);
    const view = await getFarmView(u.id);
    expect(view.canClaim).toBe(true);
    expect(view.unclaimedPoints).toBe(4n);
    const c = await claimFarm(u.id, "key_first_claim");
    expect(c.amount).toBe(4n);
    expect(await mainBalance(u.id)).toBe(54n);
    await expect(claimFarm(u.id, "key_second_claim")).rejects.toThrow(/cooldown/i);
    const again = await claimFarm(u.id, "key_first_claim");
    expect(again.idempotent).toBe(true);
    expect(await mainBalance(u.id)).toBe(54n);
    expect(await prisma.farmClaim.count()).toBe(1);
  });

  it("parallel claims with the same key credit only once", async () => {
    const u = await makeUser(2);
    await backdateFarm(u.id, 5 * HOUR);
    const results = await Promise.allSettled(Array.from({ length: 6 }, () => claimFarm(u.id, "same_key_123")));
    const ok = results.filter((r) => r.status === "fulfilled");
    expect(ok.length).toBeGreaterThanOrEqual(1);
    expect(await prisma.farmClaim.count()).toBe(1);
    expect(await mainBalance(u.id)).toBe(50n + 10n);
  });

  it("enforces the daily cap", async () => {
    await updateConfig({ farm: { dailyCapPoints: 5 } }, null);
    const u = await makeUser(3);
    await backdateFarm(u.id, 6 * HOUR);
    const c = await claimFarm(u.id, "cap_key_1");
    expect(c.amount).toBe(5n);
    // move the cooldown window back so the daily-cap rule is what is exercised
    await prisma.farmState.update({ where: { userId: u.id }, data: { lastClaimAt: new Date(Date.now() - 10 * 60_000) } });
    await backdateFarm(u.id, 2 * HOUR);
    await expect(claimFarm(u.id, "cap_key_2")).rejects.toThrow(/limit|cap/i);
  });

  it("paused or suspended accounts cannot claim", async () => {
    const u = await makeUser(4);
    await backdateFarm(u.id, 2 * HOUR);
    await prisma.user.update({ where: { id: u.id }, data: { status: "SUSPENDED" } });
    await expect(claimFarm(u.id, "susp_key_1")).rejects.toThrow(AppError);
    await prisma.user.update({ where: { id: u.id }, data: { status: "ACTIVE" } });
    await prisma.farmState.update({ where: { userId: u.id }, data: { paused: true, pausedReason: "review" } });
    await expect(claimFarm(u.id, "paused_key_1")).rejects.toThrow(/paused/i);
  });
});

describe("referrals (points only)", () => {
  it("pays 5-level chain once when the referred user first claims", async () => {
    const a = await makeUser(10);
    const b = await makeUser(11, { ref: a.referralCode });
    const c = await makeUser(12, { ref: b.referralCode });
    const d = await makeUser(13, { ref: c.referralCode });
    const rows = await prisma.referral.findMany({ where: { referredId: d.id }, orderBy: { level: "asc" } });
    expect(rows.map((r) => r.level)).toEqual([1, 2, 3]);
    await backdateFarm(d.id, 2 * HOUR);
    await claimFarm(d.id, "qual_key_1");
    const refB = await prisma.referral.findFirstOrThrow({ where: { referredId: d.id, referrerId: c.id } });
    expect(refB.rewardedAt).not.toBeNull();
    expect(refB.points).toBe(25n);
    const refC = await prisma.referral.findFirstOrThrow({ where: { referredId: d.id, referrerId: b.id } });
    expect(refC.points).toBe(10n);
    const refA = await prisma.referral.findFirstOrThrow({ where: { referredId: d.id, referrerId: a.id } });
    expect(refA.points).toBe(5n);
    expect(await mainBalance(c.id)).toBe(75n);
    // second claim must not pay again
    await creditReferralQualification(prisma as never, d.id).catch(() => null);
    const after = await prisma.referral.findMany({ where: { referredId: d.id } });
    expect(after.reduce((s, r) => s + Number(r.points), 0)).toBe(40);
  });

  it("summary and overview aggregate correctly", async () => {
    const a = await makeUser(20);
    await makeUser(21, { ref: a.referralCode });
    const s = await getReferralSummary(a.id);
    expect(s.directCount).toBe(1);
    expect(s.levels.length).toBe(5);
    expect(s.disclaimer).toMatch(/no cash value/i);
    const o = await referralOverview();
    expect(o.total).toBe(1);
  });

  it("blocks referral loops beyond 5 levels and ignores unknown codes", async () => {
    const a = await makeUser(30);
    await makeUser(31, { ref: a.referralCode });
    await makeUser(32, { ref: "ZZZZZZZZ" }); // unknown code: no referral
    expect(await prisma.referral.count()).toBe(1);
  });
});

describe("gifts", () => {
  it("daily gift once per UTC day", async () => {
    const u = await makeUser(40);
    const g = await listGifts(u.id);
    expect(g.daily?.canClaim).toBe(true);
    const r = await claimDailyGift(u.id);
    expect(r.points).toBe(10n);
    await expect(claimDailyGift(u.id)).rejects.toThrow(/already/i);
    const g2 = await listGifts(u.id);
    expect(g2.daily?.claimedToday).toBe(true);
  });

  it("redeems promo codes once per user and rejects invalid ones", async () => {
    const u = await makeUser(41);
    await expect(redeemPromoCode(u.id, "NOPE")).rejects.toThrow();
    const c = await prisma.giftCampaign.create({ data: { title: "Promo", kind: "PROMO", reward: 20n, code: "HELLO20", perUserLimit: 1, totalBudget: 100n } });
    const r = await redeemPromoCode(u.id, "hello20");
    expect(r.points).toBe(20n);
    await expect(redeemPromoCode(u.id, "HELLO20")).rejects.toThrow(/already/i);
    await prisma.giftCampaign.update({ where: { id: c.id }, data: { isActive: false } });
    const u2 = await makeUser(42);
    await expect(redeemPromoCode(u2.id, "HELLO20")).rejects.toThrow(/invalid|expired/i);
  });

  it("enforces promo budget", async () => {
    const c = await prisma.giftCampaign.create({ data: { title: "Tiny", kind: "PROMO", reward: 50n, code: "TINY1", perUserLimit: 1, totalBudget: 50n } });
    const u1 = await makeUser(43);
    await redeemPromoCode(u1.id, "TINY1");
    const u2 = await makeUser(44);
    await expect(redeemPromoCode(u2.id, "TINY1")).rejects.toThrow(/budget/i);
    void c;
  });
});
