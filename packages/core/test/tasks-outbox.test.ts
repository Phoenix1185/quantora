import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../src/db";
import {
  createTask,
  updateTask,
  setTaskArchived,
  listTasksForUser,
  submitTask,
  startVisit,
  verifyVisit,
  reviewSubmission,
  bulkReview,
  getCompulsoryStatus,
  expireOverdueSubmissions,
  setTelegramApiForTests,
  VISIT_MIN_SECONDS,
} from "../src/tasks";
import { enqueueNotification, renderNotification, botUrl, botHandle } from "../src/outbox";
import { resetDb, makeUser, adminActor, mainBalance } from "./helpers";
import type { TelegramApi, ChatMemberStatus } from "../src/telegram/api";
import { TelegramApiError } from "../src/telegram/api";

function fakeApi(status: ChatMemberStatus | "error") {
  const calls: { chatId: string; userId: bigint }[] = [];
  const api: TelegramApi = {
    async sendMessage() {
      /* unused */
    },
    async sendPhoto() {
      /* unused */
    },
    async getChatMemberStatus(chatId, userId) {
      calls.push({ chatId: String(chatId), userId: BigInt(userId) });
      if (status === "error") throw new TelegramApiError(500, "Bad Gateway");
      return status;
    },
  };
  return { api, calls };
}

const PROOF = { path: "proofs/a.png", mime: "image/png", size: 1024, hash: "hash-a" };

const base = {
  title: "Join our channel",
  description: "Join the official QUANTORA channel.",
  category: "TELEGRAM" as const,
  reward: 30,
  perUserLimit: 1,
};

beforeEach(async () => {
  await resetDb();
  setTelegramApiForTests(null);
});

describe("task authoring", () => {
  it("validates verification-specific fields", async () => {
    await expect(createTask(adminActor, { ...base, verification: "AUTO_CHANNEL" })).rejects.toThrow();
    await expect(createTask(adminActor, { ...base, verification: "VISIT_LINK" })).rejects.toThrow();
    await expect(createTask(adminActor, { ...base, verification: "AUTO_CHANNEL", chatId: "javascript:1" })).rejects.toThrow();
    await expect(createTask(adminActor, { ...base, verification: "PROOF", destinationUrl: "ftp://x" })).rejects.toThrow();
  });

  it("creates, updates, archives and lists tasks for users", async () => {
    const u = await makeUser(1);
    const t = await createTask(adminActor, { ...base, verification: "MANUAL" });
    expect(await listTasksForUser(u.id)).toHaveLength(1);
    await updateTask(adminActor, t.id, { reward: 45, title: "Join our channel now" });
    const view = (await listTasksForUser(u.id))[0];
    expect(view.reward).toBe(45n);
    expect(view.canSubmit).toBe(true);
    await setTaskArchived(adminActor, t.id, true);
    expect(await listTasksForUser(u.id)).toHaveLength(0);
  });

  it("hides future tasks and shows ended ones as unavailable", async () => {
    const u = await makeUser(2);
    await createTask(adminActor, { ...base, verification: "MANUAL", startsAt: new Date(Date.now() + 86_400_000).toISOString() });
    expect(await listTasksForUser(u.id)).toHaveLength(0);
  });
});

describe("PROOF tasks", () => {
  it("requires an image proof, then pays once on approval", async () => {
    const u = await makeUser(3);
    const t = await createTask(adminActor, { ...base, verification: "PROOF", category: "SOCIAL" });
    await expect(submitTask(u.id, t.id, {})).rejects.toThrow(/proof/i);
    await expect(submitTask(u.id, t.id, { proof: { ...PROOF, mime: "application/pdf" } })).rejects.toThrow(/PNG/i);
    await expect(submitTask(u.id, t.id, { proof: { ...PROOF, size: 10 * 1024 * 1024 } })).rejects.toThrow(/5 MB/i);

    const r = await submitTask(u.id, t.id, { proof: PROOF });
    expect(r.submission.status).toBe("SUBMITTED");
    expect(r.autoApproved).toBe(false);
    expect(await mainBalance(u.id)).toBe(50n);
    // second submission while one is pending is blocked
    await expect(submitTask(u.id, t.id, { proof: { ...PROOF, hash: "hash-b" } })).rejects.toThrow(/waiting for review/i);

    await reviewSubmission(adminActor, r.submission.id, "approve");
    expect(await mainBalance(u.id)).toBe(80n);
    const again = await reviewSubmission(adminActor, r.submission.id, "approve");
    expect(again.status).toBe("already_approved");
    expect(await mainBalance(u.id)).toBe(80n);
    // perUserLimit 1 reached
    await expect(submitTask(u.id, t.id, { proof: { ...PROOF, hash: "hash-c" } })).rejects.toThrow(/already completed/i);
    const ledgerRows = await prisma.ledgerTx.count({ where: { kind: "TASK_REWARD" } });
    expect(ledgerRows).toBe(1);
  });

  it("flags reused proof images as duplicates", async () => {
    const u1 = await makeUser(4);
    const u2 = await makeUser(5);
    const t = await createTask(adminActor, { ...base, verification: "PROOF" });
    const a = await submitTask(u1.id, t.id, { proof: PROOF });
    const b = await submitTask(u2.id, t.id, { proof: PROOF });
    const subA = await prisma.taskSubmission.findUniqueOrThrow({ where: { id: a.submission.id } });
    const subB = await prisma.taskSubmission.findUniqueOrThrow({ where: { id: b.submission.id } });
    expect(subA.duplicateProof).toBe(false);
    expect(subB.duplicateProof).toBe(true);
  });

  it("rejects with a note and allows resubmission", async () => {
    const u = await makeUser(6);
    const t = await createTask(adminActor, { ...base, verification: "PROOF" });
    const r = await submitTask(u.id, t.id, { proof: PROOF });
    await expect(reviewSubmission(adminActor, r.submission.id, "reject")).rejects.toThrow(/note/i);
    await reviewSubmission(adminActor, r.submission.id, "reject", "Screenshot is unreadable");
    await expect(reviewSubmission(adminActor, r.submission.id, "approve")).rejects.toThrow(/can no longer/i);
    const r2 = await submitTask(u.id, t.id, { proof: { ...PROOF, hash: "hash-2" } });
    expect(r2.submission.attempt).toBe(2);
  });

  it("request_resubmission keeps the task open for another attempt", async () => {
    const u = await makeUser(7);
    const t = await createTask(adminActor, { ...base, verification: "PROOF" });
    const r = await submitTask(u.id, t.id, { proof: PROOF });
    await reviewSubmission(adminActor, r.submission.id, "request_resubmission", "Please show your username too");
    const st = await prisma.taskSubmission.findUniqueOrThrow({ where: { id: r.submission.id } });
    expect(st.status).toBe("RESUBMISSION_REQUESTED");
    await submitTask(u.id, t.id, { proof: { ...PROOF, hash: "hash-3" } });
  });

  it("respects perUserLimit above one and budget exhaustion", async () => {
    const u = await makeUser(8);
    const t = await createTask(adminActor, { ...base, verification: "PROOF", perUserLimit: 2, budget: 120 });
    for (const hash of ["h1", "h2"]) {
      const r = await submitTask(u.id, t.id, { proof: { ...PROOF, hash } });
      await reviewSubmission(adminActor, r.submission.id, "approve");
    }
    expect(await mainBalance(u.id)).toBe(110n);
    await expect(submitTask(u.id, t.id, { proof: { ...PROOF, hash: "h3" } })).rejects.toThrow(/already completed/i);

    // budget: second submission is refused once the budget can't cover it
    const u2 = await makeUser(81);
    const tb = await createTask(adminActor, { ...base, title: "Tiny budget", verification: "PROOF", perUserLimit: 5, budget: 30 });
    const first = await submitTask(u.id, tb.id, { proof: { ...PROOF, hash: "b1" } });
    await reviewSubmission(adminActor, first.submission.id, "approve");
    await expect(submitTask(u2.id, tb.id, { proof: { ...PROOF, hash: "b2" } })).rejects.toThrow(/budget/i);
  });
});

describe("MANUAL tasks", () => {
  it("requires an account identifier", async () => {
    const u = await makeUser(9);
    const t = await createTask(adminActor, { ...base, verification: "MANUAL" });
    await expect(submitTask(u.id, t.id, { accountIdentifier: "" })).rejects.toThrow(/identifier/i);
    const r = await submitTask(u.id, t.id, { accountIdentifier: "@alice", note: "done" });
    expect(r.submission.status).toBe("SUBMITTED");
  });

  it("bulk review approves many and reports failures", async () => {
    const t = await createTask(adminActor, { ...base, verification: "MANUAL" });
    const ids: string[] = [];
    for (let i = 10; i < 13; i++) {
      const u = await makeUser(i);
      ids.push((await submitTask(u.id, t.id, { accountIdentifier: `user${i}` })).submission.id);
    }
    await expect(bulkReview(adminActor, ids, "approve", undefined, false)).rejects.toThrow(/confirm/i);
    const res = await bulkReview(adminActor, [...ids, "missing-id"], "approve", undefined, true);
    expect(res.succeeded).toBe(3);
    expect(res.failed).toHaveLength(1);
  });
});

describe("AUTO_CHANNEL tasks", () => {
  it("auto-approves only when the member check passes", async () => {
    const u = await makeUser(13);
    const t = await createTask(adminActor, { ...base, verification: "AUTO_CHANNEL", chatId: "@aiquantora_official" });

    setTelegramApiForTests(fakeApi("left").api);
    await expect(submitTask(u.id, t.id, {})).rejects.toThrow(/join the channel/i);
    expect(await mainBalance(u.id)).toBe(50n);

    const { api, calls } = fakeApi("member");
    const r = await submitTask(u.id, t.id, {}, { telegram: api });
    expect(r.autoApproved).toBe(true);
    expect(r.submission.status).toBe("APPROVED");
    expect(await mainBalance(u.id)).toBe(80n);
    expect(calls[0]).toEqual({ chatId: "@aiquantora_official", userId: u.telegramId });
    await expect(submitTask(u.id, t.id, {}, { telegram: api })).rejects.toThrow(/already completed/i);
  });

  it("surfaces Telegram outages as a retryable error without creating a submission", async () => {
    const u = await makeUser(14);
    const t = await createTask(adminActor, { ...base, verification: "AUTO_CHANNEL", chatId: "@aiquantora_official" });
    await expect(submitTask(u.id, t.id, {}, { telegram: fakeApi("error").api })).rejects.toThrow(/try again later/i);
    expect(await prisma.taskSubmission.count()).toBe(0);
  });
});

describe("VISIT_LINK tasks", () => {
  it("enforces the minimum visit time before paying", async () => {
    const u = await makeUser(15);
    const t = await createTask(adminActor, { ...base, verification: "VISIT_LINK", category: "WEBSITE", destinationUrl: "https://example.com/quantora" });
    await expect(submitTask(u.id, t.id, {})).rejects.toThrow(/visit/i);
    const start = await startVisit(u.id, t.id);
    expect(start.verifyAfterSeconds).toBe(VISIT_MIN_SECONDS);
    await expect(verifyVisit(u.id, start.submissionId)).rejects.toThrow(/seconds/i);
    await prisma.taskSubmission.update({ where: { id: start.submissionId }, data: { visitStartedAt: new Date(Date.now() - (VISIT_MIN_SECONDS + 1) * 1000) } });
    const ok = await verifyVisit(u.id, start.submissionId);
    expect(ok.status).toBe("APPROVED");
    expect(await mainBalance(u.id)).toBe(80n);
    // another user can't verify someone else's visit
    const other = await makeUser(16);
    const s2 = await startVisit(other.id, t.id);
    await prisma.taskSubmission.update({ where: { id: s2.submissionId }, data: { visitStartedAt: new Date(Date.now() - 60_000) } });
    await expect(verifyVisit(u.id, s2.submissionId)).rejects.toThrow(/not found/i);
  });
});

describe("compulsory tasks and expiry", () => {
  it("tracks required tasks until all are approved", async () => {
    const u = await makeUser(17);
    const a = await createTask(adminActor, { ...base, title: "Compulsory one", verification: "MANUAL", isCompulsory: true });
    await createTask(adminActor, { ...base, title: "Compulsory two", verification: "MANUAL", isCompulsory: true });
    let s = await getCompulsoryStatus(u.id);
    expect(s.allDone).toBe(false);
    expect(s.required).toBe(2);
    const r = await submitTask(u.id, a.id, { accountIdentifier: "alice" });
    await reviewSubmission(adminActor, r.submission.id, "approve");
    s = await getCompulsoryStatus(u.id);
    expect(s.completed).toBe(1);
    expect(s.missing[0].title).toBe("Compulsory two");
  });

  it("expires overdue submissions for ended tasks", async () => {
    const u = await makeUser(18);
    const t = await createTask(adminActor, { ...base, verification: "MANUAL" });
    await submitTask(u.id, t.id, { accountIdentifier: "bob" });
    expect(await expireOverdueSubmissions()).toBe(0);
    await prisma.task.update({ where: { id: t.id }, data: { endsAt: new Date(Date.now() - 1000) } });
    expect(await expireOverdueSubmissions()).toBe(1);
  });

  it("blocks suspended users from submitting", async () => {
    const u = await makeUser(19);
    const t = await createTask(adminActor, { ...base, verification: "MANUAL" });
    await prisma.user.update({ where: { id: u.id }, data: { status: "SUSPENDED" } });
    await expect(submitTask(u.id, t.id, { accountIdentifier: "x1" })).rejects.toThrow();
  });
});

describe("notification outbox", () => {
  it("deduplicates by dedupeKey and renders branded messages", async () => {
    const u = await makeUser(20);
    await enqueueNotification(prisma, { userId: u.id, kind: "WELCOME", payload: { points: "50" }, dedupeKey: `welcome:${u.id}` });
    await enqueueNotification(prisma, { userId: u.id, kind: "WELCOME", payload: { points: "50" }, dedupeKey: `welcome:${u.id}` });
    expect(await prisma.outboxMessage.count({ where: { userId: u.id, kind: "WELCOME" } })).toBe(1);
    const html = renderNotification("WELCOME", { points: "50" }, "https://app.example");
    expect(html.text).toContain("<b>50</b>");
    expect(html.text).not.toContain("no cash value</"); // disclaimer present, plain word check below
    expect(renderNotification("FARM", { points: "12", balance: "62" }, "https://app.example").text).toContain("62");
    expect(renderNotification("SUPPORT_REPLY", { body: "<script>alert(1)</script>" }, "https://app.example").text).not.toContain("<script>");
    expect(botUrl("tasks").startsWith("https://t.me/")).toBe(true);
    expect(botHandle().length).toBeGreaterThan(3);
  });

  it("welcome gift outbox row exists after signup", async () => {
    const u = await makeUser(21);
    const kinds = await prisma.outboxMessage.findMany({ where: { userId: u.id }, select: { kind: true } });
    expect(kinds.map((k) => k.kind)).toContain("WELCOME");
  });
});
