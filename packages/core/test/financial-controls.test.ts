import { afterEach, describe, expect, it } from "vitest";
import { hasPermission } from "../src/auth";
import { isRealMoneyEnabled, requireRealMoneyEnabled } from "../src/readiness";
import { timingSafeEqualStrings } from "../src/utils";

const original = process.env.REAL_MONEY_ENABLED;

afterEach(() => {
  if (original === undefined) delete process.env.REAL_MONEY_ENABLED;
  else process.env.REAL_MONEY_ENABLED = original;
});

describe("real-money mode guard", () => {
  it("is closed by default and returns a deterministic disabled error", () => {
    delete process.env.REAL_MONEY_ENABLED;
    expect(isRealMoneyEnabled()).toBe(false);
    expect(() => requireRealMoneyEnabled()).toThrowError(expect.objectContaining({ code: "real_money_disabled", status: 503 }));
  });

  it("opens only when REAL_MONEY_ENABLED is explicitly true", () => {
    process.env.REAL_MONEY_ENABLED = "TRUE";
    expect(isRealMoneyEnabled()).toBe(false);
    process.env.REAL_MONEY_ENABLED = "true";
    expect(isRealMoneyEnabled()).toBe(true);
    expect(() => requireRealMoneyEnabled()).not.toThrow();
  });
});

describe("constant-time string comparison", () => {
  it("handles equal, mismatched, and missing values safely", () => {
    expect(timingSafeEqualStrings("secret", "secret")).toBe(true);
    expect(timingSafeEqualStrings("secret", "secreT")).toBe(false);
    expect(timingSafeEqualStrings("secret", "secret-longer")).toBe(false);
    expect(timingSafeEqualStrings("", "")).toBe(true);
    expect(timingSafeEqualStrings("", "x")).toBe(false);
  });
});

describe("reports dashboard permission parity", () => {
  it("allows only roles with reports.read", () => {
    expect(hasPermission("SUPER_ADMIN", "reports.read")).toBe(true);
    expect(hasPermission("TASK_MANAGER", "reports.read")).toBe(true);
    expect(hasPermission("MARKETING", "reports.read")).toBe(true);
    expect(hasPermission("ANALYST", "reports.read")).toBe(true);
    expect(hasPermission("SUPPORT", "reports.read")).toBe(false);
  });
});
