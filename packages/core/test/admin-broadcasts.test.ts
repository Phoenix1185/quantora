import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../src/db";
import { hashPassword, hasPermission, loginAdmin, revokeAdminSession, verifyAdminSession } from "../src/auth";
import { resolveAudience, createBroadcast, claimNextBroadcast, processBroadcast, broadcastDetail, SEGMENT_LABELS } from "../src/broadcasts";
import { sendUserSupportMessage, adminReply, getUserSupport, takeTicketsToAlert } from "../src/support";
import { exportUsersCsv, auditList, dashboardStats, createStaff, updateStaff, listStaff } from "../src/admin";
import { resetDb, makeUser, makeAdmin, adminActor, mainBalance } from "./helpers";
import { markdownToTelegramHtml } from "../src/format";
import { AppError } from "../src/errors";
import type { TelegramApi, ChatMemberStatus } from "../src/telegram/api";
import { TelegramApiError } from "../src/telegram/api";

function testApi(opts: { block?: Set<string>; fail?: Set<string> } = {}) {
  const sent: { chatId: string; text: string; buttons?: unknown }[] = [];
  const api: TelegramApi = {
    async sendMessage(chatId, text, o) {
      const id = String(chatId);
      if (opts.block?.has(id)) throw new TelegramApiError(403, "Forbidden: bot was blocked by the user");
      if (opts.fail?.has(id)) throw new TelegramApiError(500, "Internal server error");
      sent.push({ chatId: id, text, buttons: o?.buttons });
    },
    async sendPhoto() {
      /* not used */
    },
    async getChatMemberStatus(): Promise<ChatMemberStatus> {
      return "member";
    },
  };
  return { api, sent };
}

beforeEach(resetDb);

describe("admin authentication", () => {
  it("logs in with correct password, creates a server session and revokes it", async () => {
    const a = await prisma.adminUser.create({ data: { email: "boss@test.local", name: "Boss", role: "SUPER_ADMIN", passwordHash: await hashPassword("StrongPass123") } });
    await expect(loginAdmin("boss@test.local", "wrong-pass", { ip: "10.0.0.9" })).rejects.toThrow(/incorrect/i);
    const { token } = await loginAdmin("boss@test.local", "StrongPass123", { ip: "10.0.0.9", userAgent: "vitest" });
    const ctx = await verifyAdminSession(token);
    expect(ctx.admin.id).toBe(a.id);
    expect(ctx.admin.role).toBe("SUPER_ADMIN");
    await revokeAdminSession(ctx.sessionId);
    await expect(verifyAdminSession(token)).rejects.toThrow(/expired/i);
    const failed = await prisma.auditLog.count({ where: { action: "admin.login.failed" } });
    expect(failed).toBeGreaterThanOrEqual(1);
  });

  it("enforces role permissions", () => {
    expect(hasPermission("SUPER_ADMIN", "staff.manage")).toBe(true);
    expect(hasPermission("TASK_MANAGER", "staff.manage")).toBe(false);
    expect(hasPermission("TASK_MANAGER", "tasks.review")).toBe(true);
    expect(hasPermission("MARKETING", "broadcasts.manage")).toBe(true);
    expect(hasPermission("ANALYST", "users.manage")).toBe(false);
    expect(hasPermission("SUPPORT", "support.manage")).toBe(true);
  });

  it("staff CRUD protects the last super admin and self-demotion", async () => {
    const a = await makeAdmin("SUPER_ADMIN");
    const created = await createStaff(adminActor, { email: "mod@test.local", name: "Mod", role: "SUPPORT", password: "StrongPass123" });
    expect((await listStaff()).length).toBe(2);
    await updateStaff(adminActor, created.id, { role: "MARKETING" });
    await expect(updateStaff({ ...adminActor, id: a.id }, a.id, { isActive: false })).rejects.toThrow(/own account/);
    const other = await makeAdmin("TASK_MANAGER");
    await prisma.adminUser.update({ where: { id: a.id }, data: { isActive: false } });
    await expect(updateStaff({ ...adminActor, id: a.id }, other.id, { isActive: true })).resolves.toBeUndefined();
  });
});

describe("broadcasts", () => {
  it("resolves audience segments and respects exclusions", async () => {
    const a = await makeUser(1);
    const b = await makeUser(2, { ref: a.referralCode });
    void b;
    await prisma.user.update({ where: { id: a.id }, data: { lastSeenAt: new Date(Date.now() - 30 * 86400000), createdAt: new Date(Date.now() - 30 * 86400000) } });
    const all = await resolveAudience({ segments: ["all"] });
    expect(all.length).toBe(2);
    const referrers = await resolveAudience({ segments: ["referrers"] });
    expect(referrers).toEqual([a.id]);
    const inactive = await resolveAudience({ segments: ["inactive_7d"] });
    expect(inactive).toContain(a.id);
    const excluded = await resolveAudience({ segments: ["all"], excludeIds: [a.id] });
    expect(excluded).not.toContain(a.id);
    expect(Object.keys(SEGMENT_LABELS).length).toBe(8);
  });

  it("queues, claims and sends a broadcast, tracking failures and blocks", async () => {
    const a = await makeUser(3);
    const b = await makeUser(4);
    const c = await makeUser(5);
    await createBroadcast(adminActor, { title: "Hello", content: "**Welcome** to QUANTORA", buttons: [{ text: "Open", url: "https://example.com" }], audience: { segments: ["all"] }, action: "send_now" });
    const claimed = await claimNextBroadcast();
    expect(claimed).not.toBeNull();
    const { api, sent } = testApi({ block: new Set([String(b.telegramId)]), fail: new Set([String(c.telegramId)]) });
    await processBroadcast(claimed!.id, api, { batchSize: 5 });
    expect(sent.length).toBe(1);
    expect(sent[0].chatId).toBe(String(a.telegramId));
    const d = await broadcastDetail(claimed!.id);
    expect(d.sentCount).toBe(1);
    expect(d.failedCount).toBe(1);
    expect(d.blockedCount).toBe(1);
    expect(d.status).toBe("FAILED");
  });

  it("rejects empty audiences and invalid button URLs", async () => {
    await expect(createBroadcast(adminActor, { title: "No one", content: "Hi", audience: { segments: [] }, action: "send_now" })).rejects.toThrow();
    await expect(
      createBroadcast(adminActor, { title: "Bad link", content: "Hi", buttons: [{ text: "x", url: "javascript:alert(1)" }], audience: { segments: ["all"] }, action: "send_now" })
    ).rejects.toThrow();
  });
});

describe("support", () => {
  it("creates a ticket, alerts admins once and replies via outbox", async () => {
    const u = await makeUser(6);
    const t = await sendUserSupportMessage(u.id, "I need help with my farm points");
    await sendUserSupportMessage(u.id, "Any update?");
    const ticket = await getUserSupport(u.id);
    expect(ticket?.messages.length).toBe(2);
    const alerts = await takeTicketsToAlert(5);
    expect(alerts.length).toBe(1);
    expect(await takeTicketsToAlert(5)).toHaveLength(0);
    await adminReply(adminActor, t.id, "We're on it!");
    const outbox = await prisma.outboxMessage.findFirst({ where: { userId: u.id, kind: "SUPPORT_REPLY" } });
    expect(outbox).not.toBeNull();
    const after = await prisma.supportTicket.findUniqueOrThrow({ where: { id: t.id } });
    expect(after.status).toBe("PENDING");
  });
});

describe("exports and audit", () => {
  it("exports users as CSV with balances", async () => {
    const u = await makeUser(7);
    const csv = await exportUsersCsv({});
    expect(csv.split("\r\n")[0]).toContain("telegramId");
    expect(csv).toContain(u.id);
    expect(csv).toContain("50");
  });
  it("audit log is append-only and queryable", async () => {
    const u = await makeUser(8);
    await sendUserSupportMessage(u.id, "hi");
    const list = await auditList({ action: "support" });
    expect(list.items.length).toBeGreaterThanOrEqual(1);
    const row = list.items[0];
    await expect(prisma.auditLog.delete({ where: { id: row.id } })).rejects.toThrow();
  });
  it("dashboard returns consistent numbers", async () => {
    await makeUser(9);
    const d = await dashboardStats();
    expect(d.users.total).toBe(1);
    expect(d.points.outstanding).toBe(50n);
    expect(d.series.signups.length).toBe(14);
    expect(await mainBalance((await makeUser(10)).id)).toBe(50n);
  });
});

describe("markdown rendering", () => {
  it("escapes HTML and keeps safe links", () => {
    const html = markdownToTelegramHtml("**Hi** <script>alert(1)</script> [site](https://example.com)");
    expect(html).toContain("<b>Hi</b>");
    expect(html).not.toContain("<script>");
    expect(html).toContain('href="https://example.com"');
  });
  it("drops javascript: links", () => {
    const html = markdownToTelegramHtml("[x](javascript:alert(1))");
    expect(html).not.toContain("javascript:");
  });
});
