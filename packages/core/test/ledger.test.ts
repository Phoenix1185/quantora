import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../src/db";
import { postLedger, reconcileLedger, adminLedgerAction, totals } from "../src/ledger";
import { resetDb, makeUser, adminActor, mainBalance, frozenBalance } from "./helpers";
import { AppError } from "../src/errors";

async function credit(userId: string, amount: bigint, key: string) {
  return prisma.$transaction((tx) =>
    postLedger(tx, {
      kind: "WELCOME_GIFT",
      idempotencyKey: key,
      postings: [
        { account: { system: "MINT" }, delta: -amount },
        { account: { userId, kind: "MAIN" }, delta: amount },
      ],
    })
  );
}

beforeEach(async () => {
  await resetDb();
});

describe("double-entry ledger", () => {
  it("credits the user and mirrors issuance on the mint account", async () => {
    const u = await makeUser(1); // welcome gift 50
    expect(await mainBalance(u.id)).toBe(50n);
    const t = await totals();
    expect(t.outstanding).toBe(50n);
    expect(t.mintBalance).toBe(-50n);
    const rec = await reconcileLedger();
    expect(rec.ok).toBe(true);
  });

  it("is idempotent for the same key", async () => {
    const u = await makeUser(2);
    const before = await mainBalance(u.id);
    const r1 = await credit(u.id, 25n, "test:dup:1");
    const r2 = await credit(u.id, 25n, "test:dup:1");
    expect(r1.created).toBe(true);
    expect(r2.created).toBe(false);
    expect(r2.txId).toBe(r1.txId);
    expect(await mainBalance(u.id)).toBe(before + 25n);
  });

  it("rejects unbalanced postings", async () => {
    const u = await makeUser(3);
    await expect(
      prisma.$transaction((tx) =>
        postLedger(tx, {
          kind: "ADMIN_CREDIT",
          idempotencyKey: "test:unbalanced:1",
          postings: [{ account: { userId: u.id, kind: "MAIN" }, delta: 10n }],
        })
      )
    ).rejects.toThrow(AppError);
  });

  it("refuses to overdraft a user balance", async () => {
    const u = await makeUser(4);
    await expect(
      prisma.$transaction((tx) =>
        postLedger(tx, {
          kind: "ADMIN_DEBIT",
          idempotencyKey: "test:overdraft:1",
          postings: [
            { account: { userId: u.id, kind: "MAIN" }, delta: -1000n },
            { account: { system: "MINT" }, delta: 1000n },
          ],
        })
      )
    ).rejects.toThrow(/Not enough QUANT points/);
    expect(await mainBalance(u.id)).toBe(50n);
  });

  it("serializes concurrent credits without losing points", async () => {
    const u = await makeUser(5);
    const before = await mainBalance(u.id);
    await Promise.all(Array.from({ length: 10 }, (_, i) => credit(u.id, 7n, `test:conc:${i}`)));
    expect(await mainBalance(u.id)).toBe(before + 70n);
    expect((await reconcileLedger()).ok).toBe(true);
  });

  it("is append-only: postings cannot be updated or deleted", async () => {
    const u = await makeUser(6);
    const posting = await prisma.ledgerPosting.findFirstOrThrow({ where: { account: { userId: u.id, kind: "MAIN" } } });
    await expect(prisma.ledgerPosting.update({ where: { id: posting.id }, data: { delta: 1n } })).rejects.toThrow();
    await expect(prisma.ledgerPosting.delete({ where: { id: posting.id } })).rejects.toThrow();
    await expect(prisma.ledgerTx.delete({ where: { id: posting.txId } })).rejects.toThrow();
  });

  it("freeze moves value between MAIN and FROZEN and is audited", async () => {
    const u = await makeUser(7);
    await adminLedgerAction({ adminId: adminActor.id, actorLabel: adminActor.label, userId: u.id, action: "freeze", amount: 30n, reason: "manual review" });
    expect(await mainBalance(u.id)).toBe(20n);
    expect(await frozenBalance(u.id)).toBe(30n);
    const audit = await prisma.auditLog.findFirstOrThrow({ where: { action: "points.freeze" } });
    expect(audit.entityId).toBe(u.id);
    await adminLedgerAction({ adminId: adminActor.id, actorLabel: adminActor.label, userId: u.id, action: "unfreeze", amount: 10n, reason: "review passed" });
    expect(await mainBalance(u.id)).toBe(30n);
    expect(await frozenBalance(u.id)).toBe(20n);
    expect((await totals()).outstanding).toBe(50n);
  });

  it("admin actions reject zero, negative and oversized amounts", async () => {
    const u = await makeUser(8);
    for (const amount of [0n, -5n, 10_000_000_000n]) {
      await expect(adminLedgerAction({ adminId: adminActor.id, actorLabel: "A", userId: u.id, action: "credit", amount, reason: "test" })).rejects.toThrow();
    }
  });
});
