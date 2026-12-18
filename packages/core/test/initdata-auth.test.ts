import { beforeEach, describe, expect, it } from "vitest";
import { buildInitDataForTests, validateInitData } from "../src/telegram/initData";
import { prisma } from "../src/db";
import { createAdminSession, hasPermission, hashPassword, loginAdmin, passwordProblem, signUserSession, verifyAdminSession, verifyUserSession, revokeAdminSession } from "../src/auth";
import { agentProfile, priceSeries, previewPortfolio } from "../src/market-preview";
import { markdownToTelegramHtml } from "../src/format";
import { resetDb, makeAdmin } from "./helpers";

const TOKEN = process.env.BOT_TOKEN!;
const user = { id: 777_001, first_name: "Alice", username: "alice_quant" };

describe("telegram initData", () => {
  it("accepts a correctly signed payload", () => {
    const raw = buildInitDataForTests(TOKEN, user);
    const v = validateInitData(raw, TOKEN);
    expect(v.user.id).toBe("777001");
    expect(v.user.username).toBe("alice_quant");
    expect(v.nonceHash).toHaveLength(64);
  });
  it("rejects a tampered payload", () => {
    const raw = buildInitDataForTests(TOKEN, user).replace("alice_quant", "mallory_x");
    expect(() => validateInitData(raw, TOKEN)).toThrow();
  });
  it("rejects a wrong bot token", () => {
    const raw = buildInitDataForTests(TOKEN, user);
    expect(() => validateInitData(raw, "999:OTHER-TOKEN")).toThrow();
  });
  it("rejects stale auth_date", () => {
    const raw = buildInitDataForTests(TOKEN, user, { authDate: Math.floor(Date.now() / 1000) - 3600 });
    expect(() => validateInitData(raw, TOKEN, { maxAgeSeconds: 300 })).toThrow(/expired/i);
  });
  it("rejects missing/garbage hash", () => {
    expect(() => validateInitData("auth_date=1&user=%7B%7D", TOKEN)).toThrow();
    expect(() => validateInitData("", TOKEN)).toThrow();
  });
  it("sanitizes the username and drops non-https photos", () => {
    const raw = buildInitDataForTests(TOKEN, { ...user, username: "bad name!", photo_url: "http://insecure/x.png" });
    const v = validateInitData(raw, TOKEN);
    expect(v.user.username).toBeUndefined();
    expect(v.user.photoUrl).toBeUndefined();
  });
});

describe("sessions and admin auth", () => {
  beforeEach(resetDb);

  it("signs and verifies mini app tokens; rejects tampering", async () => {
    const t = await signUserSession("user-123");
    expect(await verifyUserSession(t)).toBe("user-123");
    await expect(verifyUserSession(`${t}x`)).rejects.toThrow();
    await expect(verifyUserSession(undefined)).rejects.toThrow();
  });

  it("password rules and hashing", async () => {
    expect(passwordProblem("short")).toBeTruthy();
    expect(passwordProblem("longenoughbutnodigits")).toBeTruthy();
    expect(passwordProblem("StrongPass123")).toBeNull();
    const h = await hashPassword("StrongPass123");
    expect(h).not.toContain("StrongPass123");
  });
});
