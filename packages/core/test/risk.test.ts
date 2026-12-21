import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../src/db";
import { recordAccessSignal, reviewRiskEvent } from "../src/risk";
import { resetDb, makeUser, adminActor } from "./helpers";

beforeEach(async () => {
  await resetDb();
});

describe("device-sharing risk enforcement", () => {
  it("does not re-freeze A when only A returns after both accounts are released", async () => {
    const a = await makeUser(1);
    const b = await makeUser(2);
    const context = { ip: "10.0.0.1", userAgent: "browser", deviceId: "device-1" };

    await recordAccessSignal(b.id, context);
    await recordAccessSignal(a.id, context);
    const initial = await prisma.riskEvent.findMany({ where: { type: "SHARED_ACCESS_SIGNAL" }, orderBy: { createdAt: "asc" } });
    expect(initial).toHaveLength(2);

    await reviewRiskEvent(adminActor, initial[0].id, "DISMISSED", "False positive");
    await reviewRiskEvent(adminActor, initial[1].id, "DISMISSED", "False positive");
    expect((await prisma.user.findMany({ where: { id: { in: [a.id, b.id] } } })).every((user) => user.status === "ACTIVE")).toBe(true);

    await prisma.accessSignal.updateMany({ where: { userId: b.id }, data: { createdAt: new Date(Date.now() - 11 * 60 * 1000) } });
    await recordAccessSignal(a.id, context);

    expect((await prisma.user.findUniqueOrThrow({ where: { id: a.id } })).status).toBe("ACTIVE");
  });

  it("freezes both accounts when fresh signals overlap again", async () => {
    const a = await makeUser(3);
    const b = await makeUser(4);
    const context = { ip: "10.0.0.2", userAgent: "browser-2", deviceId: "device-2" };

    await recordAccessSignal(b.id, context);
    await recordAccessSignal(a.id, context);

    expect((await prisma.user.findMany({ where: { id: { in: [a.id, b.id] } } })).every((user) => user.status === "SUSPENDED")).toBe(true);
  });
});
