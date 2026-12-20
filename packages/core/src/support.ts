import { prisma, Prisma } from "./db";
import { badRequest, notFound, conflict } from "./errors";
import { writeAudit } from "./audit";
import { enqueueNotification } from "./outbox";
import { DAY, addMs } from "./utils";

export const TICKET_STATUSES = ["OPEN", "PENDING", "RESOLVED", "CLOSED"] as const;
export const TICKET_PRIORITIES = ["LOW", "NORMAL", "HIGH", "URGENT"] as const;

function cleanBody(body: string): string {
  const b = String(body ?? "").trim();
  if (b.length < 1) throw badRequest("Write a message first.");
  if (b.length > 2000) throw badRequest("Messages can be up to 2000 characters.");
  return b;
}

/** User (Mini App or bot) sends a message; creates or continues a ticket. */
export async function sendUserSupportMessage(userId: string, body: string) {
  const text = cleanBody(body);
  const recent = await prisma.supportTicket.findFirst({
    where: { userId, status: { in: ["OPEN", "PENDING"] }, lastMessageAt: { gte: addMs(new Date(), -7 * DAY) } },
    orderBy: { lastMessageAt: "desc" },
  });
  const ticket = await prisma.$transaction(async (tx) => {
    const t =
      recent ??
      (await tx.supportTicket.create({ data: { userId, subject: text.slice(0, 80), status: "OPEN" } }));
    await tx.supportMessage.create({ data: { ticketId: t.id, userId, body: text, fromUser: true } });
    await tx.supportTicket.update({ where: { id: t.id }, data: { status: "OPEN", lastMessageAt: new Date(), alertedAt: null } });
    return t;
  });
  await writeAudit(prisma, { actorType: "USER", actorId: userId, action: "support.user_message", entityType: "SupportTicket", entityId: ticket.id });
  return ticket;
}

export async function getUserSupport(userId: string) {
  const ticket = await prisma.supportTicket.findFirst({ where: { userId }, orderBy: { lastMessageAt: "desc" }, include: { messages: { orderBy: { createdAt: "desc" }, take: 50 } } });
  return ticket ? { ...ticket, messages: [...ticket.messages].reverse() } : null;
}

export async function listTicketsAdmin(filters: { status?: string; priority?: string; q?: string; page?: number; pageSize?: number } = {}) {
  const pageSize = Math.min(100, Math.max(5, filters.pageSize ?? 25));
  const page = Math.max(1, filters.page ?? 1);
  const where: Prisma.SupportTicketWhereInput = {};
  if (filters.status === "open") where.status = { in: ["OPEN", "PENDING"] };
  else if (filters.status && filters.status !== "all") where.status = filters.status as never;
  if (filters.priority && filters.priority !== "all") where.priority = filters.priority as never;
  if (filters.q) {
    const q = filters.q.trim().slice(0, 64);
    const or: Prisma.SupportTicketWhereInput[] = [
      { subject: { contains: q, mode: "insensitive" } },
      { user: { username: { contains: q.replace(/^@/, ""), mode: "insensitive" } } },
      { user: { firstName: { contains: q, mode: "insensitive" } } },
      { user: { lastName: { contains: q, mode: "insensitive" } } },
      { user: { referralCode: { equals: q.toUpperCase() } } },
    ];
    if (/^\d{3,20}$/.test(q)) or.push({ user: { telegramId: BigInt(q) } });
    where.OR = or;
  }
  const [items, total, groups] = await Promise.all([
    prisma.supportTicket.findMany({
      where,
      orderBy: { lastMessageAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: { user: { select: { id: true, telegramId: true, username: true, firstName: true, photoUrl: true, status: true } }, messages: { orderBy: { createdAt: "desc" }, take: 1 } },
    }),
    prisma.supportTicket.count({ where }),
    prisma.supportTicket.groupBy({ by: ["status"], _count: { _all: true } }),
  ]);
  return { items, total, page, pageSize, counts: Object.fromEntries(groups.map((g) => [g.status, g._count._all])) };
}

export async function ticketDetailAdmin(id: string) {
  const t = await prisma.supportTicket.findUnique({
    where: { id },
    include: {
      messages: { orderBy: { createdAt: "asc" }, take: 200 },
      user: { select: { id: true, telegramId: true, username: true, firstName: true, lastName: true, photoUrl: true, status: true, createdAt: true, referralCode: true, qualifiedAt: true } },
    },
  });
  if (!t) throw notFound("Ticket not found.");
  return t;
}

export async function adminReply(actor: { id: string; label: string; ip?: string }, ticketId: string, body: string) {
  const text = cleanBody(body);
  return prisma.$transaction(async (tx) => {
    const t = await tx.supportTicket.findUnique({ where: { id: ticketId } });
    if (!t) throw notFound("Ticket not found.");
    if (t.status === "CLOSED") throw conflict("This ticket is closed.");
    await tx.supportMessage.create({ data: { ticketId, adminId: actor.id, body: text, fromUser: false } });
    await tx.supportTicket.update({ where: { id: ticketId }, data: { status: "PENDING", lastMessageAt: new Date(), alertedAt: new Date() } });
    await enqueueNotification(tx, { userId: t.userId, kind: "SUPPORT_REPLY", payload: { body: text }, dedupeKey: `support-reply:${Date.now()}:${ticketId}` });
    await writeAudit(tx, { actorType: "ADMIN", actorId: actor.id, actorLabel: actor.label, actorAdminId: actor.id, action: "support.reply", entityType: "SupportTicket", entityId: ticketId, ip: actor.ip });
    return { ok: true };
  });
}

export async function updateTicketAdmin(actor: { id: string; label: string; ip?: string }, ticketId: string, patch: { status?: string; priority?: string; assignedToId?: string | null }) {
  const t = await prisma.supportTicket.findUnique({ where: { id: ticketId } });
  if (!t) throw notFound("Ticket not found.");
  const data: Prisma.SupportTicketUpdateInput = {};
  if (patch.status !== undefined) {
    if (!(TICKET_STATUSES as readonly string[]).includes(patch.status)) throw badRequest("Invalid status.");
    data.status = patch.status as never;
  }
  if (patch.priority !== undefined) {
    if (!(TICKET_PRIORITIES as readonly string[]).includes(patch.priority)) throw badRequest("Invalid priority.");
    data.priority = patch.priority as never;
  }
  if (patch.assignedToId !== undefined) {
    if (patch.assignedToId) {
      const admin = await prisma.adminUser.findUnique({ where: { id: patch.assignedToId } });
      if (!admin || !admin.isActive) throw badRequest("Assignee not found.");
      data.assignedToId = patch.assignedToId;
    } else data.assignedToId = null;
  }
  await prisma.supportTicket.update({ where: { id: ticketId }, data });
  await writeAudit(prisma, { actorType: "ADMIN", actorId: actor.id, actorLabel: actor.label, actorAdminId: actor.id, action: "support.ticket_updated", entityType: "SupportTicket", entityId: ticketId, before: { status: t.status, priority: t.priority, assignedToId: t.assignedToId }, after: patch, ip: actor.ip });
}

/** Bot worker: tickets whose last user message has not been alerted yet. */
export async function takeTicketsToAlert(limit = 3): Promise<{ id: string; subject: string; userId: string; username: string | null; status: string }[]> {
  const rows = await prisma.$queryRaw<{ id: string; subject: string; userId: string; status: string }[]>(
    Prisma.sql`UPDATE "SupportTicket" SET "alertedAt" = now()
      WHERE id IN (
        SELECT id FROM "SupportTicket"
        WHERE status = 'OPEN' AND ("alertedAt" IS NULL OR "alertedAt" < "lastMessageAt")
        ORDER BY "lastMessageAt" ASC LIMIT ${limit} FOR UPDATE SKIP LOCKED
      ) RETURNING id, subject, "userId", status::text AS status`
  );
  if (!rows.length) return [];
  const users = await prisma.user.findMany({ where: { id: { in: rows.map((r) => r.userId) } }, select: { id: true, username: true } });
  const names = new Map(users.map((u) => [u.id, u.username]));
  return rows.map((r) => ({ id: r.id, subject: r.subject, userId: r.userId, username: names.get(r.userId) ?? null, status: r.status }));
}
