import { z } from "zod";
import { prisma, Prisma } from "./db";
import { AppError, badRequest, conflict, notFound, validationError } from "./errors";
import { writeAudit } from "./audit";
import { markdownToTelegramHtml, markdownToPlain } from "./format";
import { enqueueNotification } from "./outbox";
import { safeHttpUrl, sleep, addMs, DAY } from "./utils";
import { TelegramApiError, type InlineButton, type TelegramApi } from "./telegram/api";
import { getAppUrl } from "./env";

export const AUDIENCE_SEGMENTS = ["all", "new_7d", "active_7d", "inactive_7d", "referrers", "task_users", "qualified", "gift_users"] as const;
export type AudienceSegment = (typeof AUDIENCE_SEGMENTS)[number];
export const SEGMENT_LABELS: Record<AudienceSegment, string> = {
  all: "All active users",
  new_7d: "Joined in the last 7 days",
  active_7d: "Active in the last 7 days",
  inactive_7d: "Inactive for 7+ days",
  referrers: "Users with referrals",
  task_users: "Users who completed a task",
  qualified: "Qualified (first claim / task)",
  gift_users: "Users who claimed a gift",
};

export interface Audience {
  segments: AudienceSegment[];
  userIds?: string[];
  excludeIds?: string[];
}

export function parseAudience(input: unknown): Audience {
  const obj = (input ?? {}) as Record<string, unknown>;
  const rawSegs = Array.isArray(obj.segments) ? obj.segments : [];
  const segments = Array.from(new Set(rawSegs.filter((s): s is AudienceSegment => (AUDIENCE_SEGMENTS as readonly string[]).includes(String(s)))));
  const clean = (v: unknown) => (Array.isArray(v) ? Array.from(new Set(v.filter((x): x is string => typeof x === "string" && x.length <= 40))).slice(0, 500) : []);
  return { segments, userIds: clean(obj.userIds), excludeIds: clean(obj.excludeIds) };
}

const MAX_AUDIENCE = 100_000;

export async function resolveAudience(a: Audience): Promise<string[]> {
  const now = Date.now();
  const weekAgo = new Date(now - 7 * DAY);
  const clauses: Prisma.UserWhereInput[] = [];
  for (const s of a.segments) {
    switch (s) {
      case "all":
        clauses.push({});
        break;
      case "new_7d":
        clauses.push({ createdAt: { gte: weekAgo } });
        break;
      case "active_7d":
        clauses.push({ lastSeenAt: { gte: weekAgo } });
        break;
      case "inactive_7d":
        clauses.push({ OR: [{ lastSeenAt: null }, { lastSeenAt: { lt: weekAgo } }], createdAt: { lt: weekAgo } });
        break;
      case "referrers":
        clauses.push({ directReferralCount: { gt: 0 } });
        break;
      case "task_users":
        clauses.push({ submissions: { some: { status: "APPROVED" } } });
        break;
      case "qualified":
        clauses.push({ qualifiedAt: { not: null } });
        break;
      case "gift_users":
        clauses.push({ giftClaims: { some: {} } });
        break;
    }
  }
  const ids = new Set<string>();
  const hasAll = a.segments.includes("all");
  if (clauses.length) {
    const users = await prisma.user.findMany({
      where: hasAll ? { status: "ACTIVE" } : { status: "ACTIVE", OR: clauses },
      select: { id: true },
      take: MAX_AUDIENCE,
    });
    for (const u of users) ids.add(u.id);
  }
  if (a.userIds?.length) {
    const extra = await prisma.user.findMany({ where: { id: { in: a.userIds }, status: "ACTIVE" }, select: { id: true }, take: 500 });
    for (const u of extra) ids.add(u.id);
  }
  for (const ex of a.excludeIds ?? []) ids.delete(ex);
  return Array.from(ids).slice(0, MAX_AUDIENCE);
}

const buttonSchema = z.object({ text: z.string().trim().min(1).max(40), url: z.string().trim().max(512) });
export const broadcastInputSchema = z.object({
  title: z.string().trim().min(3).max(120),
  content: z.string().trim().min(1).max(3800),
  buttons: z.array(buttonSchema).max(3).default([]),
  imageUrl: z.string().trim().max(512).nullish(),
  audience: z.any(),
  scheduledAt: z.string().datetime({ offset: true }).nullish(),
  action: z.enum(["draft", "send_now", "schedule"]).default("draft"),
});
export type BroadcastInput = z.input<typeof broadcastInputSchema>;
type BroadcastParsed = z.output<typeof broadcastInputSchema>;

function parseInput(input: BroadcastInput): BroadcastParsed {
  const r = broadcastInputSchema.safeParse(input);
  if (!r.success) throw validationError(r.error.issues[0]?.message ?? "Invalid broadcast data", r.error.flatten());
  for (const b of r.data.buttons) {
    if (!safeHttpUrl(b.url) && !/^tg:\/\/resolve\?domain=[a-zA-Z0-9_]{4,32}$/.test(b.url)) throw validationError(`Button "${b.text}" needs a valid http(s) or Telegram link.`);
  }
  if (r.data.imageUrl && !safeHttpUrl(r.data.imageUrl)) throw validationError("Image URL must start with http:// or https://");
  return r.data;
}

export async function createBroadcast(actor: { id: string; label: string; ip?: string }, input: BroadcastInput) {
  const p = parseInput(input);
  const audience = parseAudience(p.audience);
  if (!audience.segments.length && !(audience.userIds?.length)) throw validationError("Choose at least one audience segment.");
  const scheduledAt = p.scheduledAt ? new Date(p.scheduledAt) : null;
  if (p.action === "schedule" && (!scheduledAt || scheduledAt.getTime() <= Date.now())) throw validationError("Pick a future schedule time.");
  const status = p.action === "draft" ? "DRAFT" : p.action === "schedule" ? "SCHEDULED" : "QUEUED";
  const b = await prisma.$transaction(async (tx) => {
    const created = await tx.broadcast.create({
      data: {
        title: p.title,
        content: p.content,
        buttons: p.buttons as unknown as object,
        imageUrl: p.imageUrl ?? null,
        audience: audience as unknown as object,
        status,
        scheduledAt: p.action === "schedule" ? scheduledAt : null,
        createdById: actor.id,
      },
    });
    if (status !== "DRAFT") await fillRecipients(tx, created.id, audience);
    return created;
  });
  await writeAudit(prisma, { actorType: "ADMIN", actorId: actor.id, actorLabel: actor.label, actorAdminId: actor.id, action: "broadcast.created", entityType: "Broadcast", entityId: b.id, after: { status, title: p.title }, ip: actor.ip });
  return b;
}

async function fillRecipients(tx: Prisma.TransactionClient, broadcastId: string, audience: Audience) {
  const ids = await resolveAudience(audience);
  for (let i = 0; i < ids.length; i += 5000) {
    await tx.broadcastRecipient.createMany({ data: ids.slice(i, i + 5000).map((userId) => ({ broadcastId, userId })), skipDuplicates: true });
  }
  await tx.broadcast.update({ where: { id: broadcastId }, data: { targetCount: ids.length } });
  return ids.length;
}

export async function updateBroadcastDraft(actor: { id: string; label: string; ip?: string }, id: string, input: BroadcastInput) {
  const b = await prisma.broadcast.findUnique({ where: { id } });
  if (!b) throw notFound("Broadcast not found.");
  if (b.status !== "DRAFT") throw conflict("Only drafts can be edited.");
  const p = parseInput(input);
  const audience = parseAudience(p.audience);
  const updated = await prisma.broadcast.update({ where: { id }, data: { title: p.title, content: p.content, buttons: p.buttons as unknown as object, imageUrl: p.imageUrl ?? null, audience: audience as unknown as object } });
  await writeAudit(prisma, { actorType: "ADMIN", actorId: actor.id, actorLabel: actor.label, actorAdminId: actor.id, action: "broadcast.updated", entityType: "Broadcast", entityId: id, ip: actor.ip });
  return updated;
}

export async function queueBroadcast(actor: { id: string; label: string; ip?: string }, id: string, scheduledAt?: Date | null) {
  const b = await prisma.broadcast.findUnique({ where: { id } });
  if (!b) throw notFound("Broadcast not found.");
  if (b.status !== "DRAFT" && b.status !== "SCHEDULED") throw conflict("This broadcast can't be queued.");
  const audience = parseAudience(b.audience);
  const status = scheduledAt && scheduledAt.getTime() > Date.now() ? "SCHEDULED" : "QUEUED";
  await prisma.$transaction(async (tx) => {
    await tx.broadcastRecipient.deleteMany({ where: { broadcastId: id, status: "PENDING" } });
    await fillRecipients(tx, id, audience);
    await tx.broadcast.update({ where: { id }, data: { status, scheduledAt: status === "SCHEDULED" ? scheduledAt : null, sentCount: 0, failedCount: 0, blockedCount: 0 } });
  });
  await writeAudit(prisma, { actorType: "ADMIN", actorId: actor.id, actorLabel: actor.label, actorAdminId: actor.id, action: "broadcast.queued", entityType: "Broadcast", entityId: id, after: { status, scheduledAt: scheduledAt?.toISOString() ?? null }, ip: actor.ip });
}

export async function pauseBroadcast(actor: { id: string; label: string; ip?: string }, id: string) {
  const r = await prisma.broadcast.updateMany({ where: { id, status: { in: ["QUEUED", "SCHEDULED", "SENDING"] } }, data: { status: "PAUSED" } });
  if (!r.count) throw conflict("This broadcast can't be paused.");
  await writeAudit(prisma, { actorType: "ADMIN", actorId: actor.id, actorLabel: actor.label, actorAdminId: actor.id, action: "broadcast.paused", entityType: "Broadcast", entityId: id, ip: actor.ip });
}

export async function resumeBroadcast(actor: { id: string; label: string; ip?: string }, id: string) {
  const b = await prisma.broadcast.findUnique({ where: { id } });
  if (!b || b.status !== "PAUSED") throw conflict("This broadcast isn't paused.");
  await prisma.broadcast.update({ where: { id }, data: { status: "QUEUED" } });
  await writeAudit(prisma, { actorType: "ADMIN", actorId: actor.id, actorLabel: actor.label, actorAdminId: actor.id, action: "broadcast.resumed", entityType: "Broadcast", entityId: id, ip: actor.ip });
}

export async function cancelBroadcast(actor: { id: string; label: string; ip?: string }, id: string) {
  const r = await prisma.broadcast.updateMany({ where: { id, status: { in: ["QUEUED", "SCHEDULED", "SENDING", "PAUSED", "DRAFT"] } }, data: { status: "CANCELLED", finishedAt: new Date() } });
  if (!r.count) throw conflict("This broadcast can't be cancelled.");
  await writeAudit(prisma, { actorType: "ADMIN", actorId: actor.id, actorLabel: actor.label, actorAdminId: actor.id, action: "broadcast.cancelled", entityType: "Broadcast", entityId: id, ip: actor.ip });
}

export async function retryFailedBroadcast(actor: { id: string; label: string; ip?: string }, id: string) {
  const r = await prisma.broadcastRecipient.updateMany({ where: { broadcastId: id, status: "FAILED", attempts: { lt: 3 } }, data: { status: "PENDING", error: null } });
  await prisma.broadcast.update({ where: { id }, data: { status: "QUEUED" } });
  await writeAudit(prisma, { actorType: "ADMIN", actorId: actor.id, actorLabel: actor.label, actorAdminId: actor.id, action: "broadcast.retry_failed", entityType: "Broadcast", entityId: id, after: { queued: r.count }, ip: actor.ip });
  return r.count;
}

export async function testSendBroadcast(actor: { id: string; label: string; telegramId: bigint | null }, id: string) {
  const b = await prisma.broadcast.findUnique({ where: { id } });
  if (!b) throw notFound("Broadcast not found.");
  if (!actor.telegramId) throw badRequest("Add your Telegram ID to your staff profile to receive test sends.");
  const { getOrCreateUser } = await import("./users");
  const { user } = await getOrCreateUser({ telegramId: actor.telegramId, firstName: actor.label, isDemo: true });
  await enqueueNotification(prisma, {
    userId: user.id,
    kind: "SYSTEM",
    payload: { title: `Test: ${b.title}`, body: markdownToPlain(b.content), tab: "account" },
  });
}

export async function listBroadcasts(filters: { status?: string; page?: number; pageSize?: number } = {}) {
  const pageSize = Math.min(100, Math.max(5, filters.pageSize ?? 20));
  const page = Math.max(1, filters.page ?? 1);
  const where: Prisma.BroadcastWhereInput = {};
  if (filters.status && filters.status !== "all") where.status = filters.status as never;
  const [items, total] = await Promise.all([
    prisma.broadcast.findMany({ where, orderBy: { createdAt: "desc" }, skip: (page - 1) * pageSize, take: pageSize }),
    prisma.broadcast.count({ where }),
  ]);
  return { items, total, page, pageSize };
}

export async function broadcastDetail(id: string) {
  const b = await prisma.broadcast.findUnique({ where: { id } });
  if (!b) throw notFound("Broadcast not found.");
  const groups = await prisma.broadcastRecipient.groupBy({ by: ["status"], where: { broadcastId: id }, _count: { _all: true } });
  const failures = await prisma.broadcastRecipient.findMany({
    where: { broadcastId: id, status: { in: ["FAILED", "BLOCKED"] } },
    orderBy: { id: "desc" },
    take: 50,
    include: { user: { select: { id: true, username: true, firstName: true } } },
  });
  return { ...b, counts: Object.fromEntries(groups.map((g) => [g.status, g._count._all])), failures };
}

// ---------------------------------------------------------------------------
// Worker-facing functions
// ---------------------------------------------------------------------------
export async function claimNextBroadcast(): Promise<{ id: string } | null> {
  const rows = await prisma.$queryRaw<{ id: string }[]>(
    Prisma.sql`UPDATE "Broadcast" SET status = 'SENDING', "startedAt" = now()
      WHERE id = (
        SELECT id FROM "Broadcast"
        WHERE status = 'QUEUED' OR (status = 'SCHEDULED' AND "scheduledAt" <= now())
        ORDER BY COALESCE("scheduledAt", "createdAt") ASC
        LIMIT 1
        FOR UPDATE SKIP LOCKED
      ) RETURNING id`
  );
  return rows[0] ?? null;
}

export function buttonsOf(b: { buttons: unknown }): InlineButton[][] {
  const arr = Array.isArray(b.buttons) ? (b.buttons as { text: string; url: string }[]) : [];
  return arr.filter((x) => x && typeof x.text === "string" && typeof x.url === "string").slice(0, 3).map((x) => [{ text: x.text.slice(0, 40), url: x.url.slice(0, 512) }]);
}

/** Processes one claimed broadcast until it is done, paused or cancelled. */
export async function processBroadcast(broadcastId: string, api: TelegramApi, opts: { batchSize?: number; onLog?: (m: string) => void } = {}): Promise<void> {
  const batch = Math.min(25, Math.max(5, opts.batchSize ?? 20));
  const log = opts.onLog ?? (() => {});
  const appUrl = getAppUrl();
  await prisma.broadcastRecipient.updateMany({ where: { broadcastId, status: "PROCESSING", createdAt: { lt: addMs(new Date(), -15 * 60_000) } }, data: { status: "PENDING" } });

  for (;;) {
    const b = await prisma.broadcast.findUnique({ where: { id: broadcastId } });
    if (!b || b.status !== "SENDING") return;
    const claimed = await prisma.$queryRaw<{ id: string; userId: string; attempts: number }[]>(
      Prisma.sql`UPDATE "BroadcastRecipient" SET status = 'PROCESSING', attempts = attempts + 1
        WHERE id IN (
          SELECT id FROM "BroadcastRecipient"
          WHERE "broadcastId" = ${broadcastId} AND status = 'PENDING' AND attempts < 3
          ORDER BY id LIMIT ${batch} FOR UPDATE SKIP LOCKED
        ) RETURNING id, "userId", attempts`
    );
    if (!claimed.length) {
      await finishIfDone(broadcastId);
      return;
    }
    const users = await prisma.user.findMany({ where: { id: { in: claimed.map((c) => c.userId) } }, select: { id: true, telegramId: true, status: true } });
    const byId = new Map(users.map((u) => [u.id, u]));
    const html = markdownToTelegramHtml(b.content);
    const buttons = buttonsOf(b);
    let sent = 0;
    let failed = 0;
    let blocked = 0;
    for (const row of claimed) {
      const u = byId.get(row.userId);
      if (!u || u.status !== "ACTIVE") {
        await prisma.broadcastRecipient.update({ where: { id: row.id }, data: { status: "BLOCKED", error: "User inactive" } });
        blocked++;
        continue;
      }
      try {
        if (b.imageUrl) await api.sendPhoto(u.telegramId, b.imageUrl, html, { buttons, disablePreview: true });
        else await api.sendMessage(u.telegramId, html, { buttons, disablePreview: true });
        await prisma.broadcastRecipient.update({ where: { id: row.id }, data: { status: "SENT", sentAt: new Date(), error: null } });
        sent++;
      } catch (err) {
        const isBlocked = err instanceof TelegramApiError && err.blocked;
        await prisma.broadcastRecipient.update({ where: { id: row.id }, data: { status: isBlocked ? "BLOCKED" : "FAILED", error: err instanceof Error ? err.message.slice(0, 200) : "send failed" } });
        if (isBlocked) blocked++;
        else failed++;
        const retry = err instanceof TelegramApiError && err.retryAfterSec ? err.retryAfterSec * 1000 : 0;
        if (retry) await sleep(Math.min(retry, 30_000));
      }
      await sleep(45);
    }
    await prisma.broadcast.update({
      where: { id: broadcastId },
      data: { sentCount: { increment: sent }, failedCount: { increment: failed }, blockedCount: { increment: blocked } },
    });
    log(`broadcast ${broadcastId}: batch ${claimed.length} sent=${sent} failed=${failed} blocked=${blocked}`);
  }
}

async function finishIfDone(broadcastId: string): Promise<void> {
  const b = await prisma.broadcast.findUnique({ where: { id: broadcastId } });
  if (!b || b.status !== "SENDING") return;
  const remaining = await prisma.broadcastRecipient.count({ where: { broadcastId, status: { in: ["PENDING", "PROCESSING"] } } });
  if (remaining > 0) return;
  const failedLeft = await prisma.broadcastRecipient.count({ where: { broadcastId, status: "FAILED", attempts: { lt: 3 } } });
  await prisma.broadcast.update({ where: { id: broadcastId }, data: { status: failedLeft ? "FAILED" : "SENT", finishedAt: new Date() } });
  await writeAudit(prisma, { actorType: "SYSTEM", action: "broadcast.finished", entityType: "Broadcast", entityId: broadcastId, after: { status: failedLeft ? "FAILED" : "SENT" } });
}

export { AppError, markdownToPlain };
