import { z } from "zod";
import { prisma, Prisma } from "./db";
import { badRequest, conflict, notFound, validationError } from "./errors";
import { writeAudit } from "./audit";
import { totals, reconcileLedger, userHistory } from "./ledger";
import { ADMIN_ROLES, hashPassword, passwordProblem, type AdminRole } from "./auth";
import { startOfUtcDay, DAY, displayName } from "./utils";
import { referralTreeForUser } from "./referrals";

export type Actor = { id: string; label: string; ip?: string };

// ---------------------------------------------------------------------------
// Dashboard
// ---------------------------------------------------------------------------
export async function dashboardStats() {
  const now = new Date();
  const day = startOfUtcDay(now);
  const week = new Date(now.getTime() - 7 * DAY);
  const month = new Date(now.getTime() - 30 * DAY);
  const [
    usersTotal, usersNew7d, usersNew30d, usersActive7d, usersQualified,
    points, claimsToday, pendingSubs, openTickets, activeTasks, approvedSubs, referralsTotal, qualifiedRefs, broadcasts,
    outboxGroups, outboxOldest,
  ] = await Promise.all([
    prisma.user.count(),
    prisma.user.count({ where: { createdAt: { gte: week } } }),
    prisma.user.count({ where: { createdAt: { gte: month } } }),
    prisma.user.count({ where: { lastSeenAt: { gte: week } } }),
    prisma.user.count({ where: { qualifiedAt: { not: null } } }),
    totals(),
    prisma.farmClaim.aggregate({ where: { createdAt: { gte: day } }, _sum: { amount: true }, _count: { _all: true } }),
    prisma.taskSubmission.count({ where: { status: { in: ["SUBMITTED", "UNDER_REVIEW"] } } }),
    prisma.supportTicket.count({ where: { status: { in: ["OPEN", "PENDING"] } } }),
    prisma.task.count({ where: { isActive: true, isArchived: false } }),
    prisma.taskSubmission.count({ where: { status: "APPROVED" } }),
    prisma.referral.count({ where: { level: 1 } }),
    prisma.referral.count({ where: { level: 1, referred: { qualifiedAt: { not: null } } } }),
    prisma.broadcast.count(),
    prisma.outboxMessage.groupBy({ by: ["status"], _count: { _all: true } }),
    prisma.outboxMessage.findFirst({ where: { status: { in: ["PENDING", "FAILED"] } }, orderBy: { createdAt: "asc" }, select: { createdAt: true } }),
  ]);

  const [signupSeries, claimSeries, rewardSeries, issuedSeries] = await Promise.all([
    prisma.$queryRaw<{ day: Date; n: bigint }[]>(Prisma.sql`SELECT date_trunc('day', "createdAt") AS day, count(*)::bigint AS n FROM "User" WHERE "createdAt" >= now() - interval '14 days' GROUP BY 1 ORDER BY 1`),
    prisma.$queryRaw<{ day: Date; n: bigint; total: bigint }[]>(Prisma.sql`SELECT date_trunc('day', "createdAt") AS day, count(*)::bigint AS n, COALESCE(sum(amount),0)::bigint AS total FROM "FarmClaim" WHERE "createdAt" >= now() - interval '14 days' GROUP BY 1 ORDER BY 1`),
    prisma.$queryRaw<{ day: Date; total: bigint }[]>(Prisma.sql`SELECT date_trunc('day', p."createdAt") AS day, COALESCE(sum(p.delta),0)::bigint AS total FROM "LedgerPosting" p JOIN "LedgerTx" t ON t.id = p."txId" WHERE t.kind = 'TASK_REWARD' AND p.delta > 0 AND p."createdAt" >= now() - interval '14 days' GROUP BY 1 ORDER BY 1`),
    prisma.$queryRaw<{ day: Date; total: bigint }[]>(Prisma.sql`SELECT date_trunc('day', p."createdAt") AS day, COALESCE(sum(-p.delta),0)::bigint AS total FROM "LedgerPosting" p JOIN "Account" a ON a.id = p."accountId" WHERE a.kind = 'MINT' AND p.delta < 0 AND p."createdAt" >= now() - interval '14 days' GROUP BY 1 ORDER BY 1`),
  ]);

  const [recentAudit, recentUsers, recentBroadcasts] = await Promise.all([
    prisma.auditLog.findMany({ orderBy: { createdAt: "desc" }, take: 50 }),
    prisma.user.findMany({ orderBy: { createdAt: "desc" }, take: 8, select: { id: true, telegramId: true, username: true, firstName: true, createdAt: true, qualifiedAt: true } }),
    prisma.broadcast.findMany({ orderBy: { createdAt: "desc" }, take: 3, select: { id: true, title: true, status: true, targetCount: true, sentCount: true, createdAt: true } }),
  ]);

  const build = <T extends { day: Date }>(rows: T[], map: (r: T) => number) => {
    const out: { day: string; value: number }[] = [];
    const by = new Map(rows.map((r) => [r.day.toISOString().slice(0, 10), r]));
    for (let i = 13; i >= 0; i--) {
      const d = new Date(day.getTime() - i * DAY).toISOString().slice(0, 10);
      const r = by.get(d);
      out.push({ day: d, value: r ? map(r) : 0 });
    }
    return out;
  };

  return {
    users: { total: usersTotal, new7d: usersNew7d, new30d: usersNew30d, active7d: usersActive7d, qualified: usersQualified },
    points: { outstanding: points.outstanding, issued: points.issued },
    claimsToday: { count: claimsToday._count._all, total: claimsToday._sum.amount ?? 0n },
    tasks: { pendingSubmissions: pendingSubs, active: activeTasks, approved: approvedSubs },
    support: { openTickets },
    referrals: { total: referralsTotal, qualified: qualifiedRefs },
    broadcasts: { total: broadcasts, recent: recentBroadcasts },
    series: {
      signups: build(signupSeries, (r) => Number(r.n)),
      claims: build(claimSeries, (r) => Number(r.total)),
      taskRewards: build(rewardSeries, (r) => Number(r.total)),
      issued: build(issuedSeries, (r) => Number(r.total)),
    },
    outbox: { pending: outboxGroups.find((g) => g.status === "PENDING")?._count._all ?? 0, failed: outboxGroups.find((g) => g.status === "FAILED")?._count._all ?? 0, dead: outboxGroups.find((g) => g.status === "DEAD")?._count._all ?? 0, oldestPending: outboxOldest?.createdAt ?? null },
    recentAudit,
    recentUsers,
  };
}

export async function healthCheck() {
  const t0 = Date.now();
  let db = false;
  try {
    await prisma.$queryRaw(Prisma.sql`SELECT 1`);
    db = true;
  } catch {
    db = false;
  }
  const dbLatencyMs = Date.now() - t0;
  const [outbox, submissions] = await Promise.all([
    prisma.outboxMessage.groupBy({ by: ["status"], _count: { _all: true } }),
    prisma.taskSubmission.count({ where: { status: { in: ["SUBMITTED", "UNDER_REVIEW"] } } }),
  ]);
  let reconcile: Awaited<ReturnType<typeof reconcileLedger>> | null = null;
  if (db) reconcile = await reconcileLedger(5);
  return { db, dbLatencyMs, outbox: Object.fromEntries(outbox.map((o) => [o.status, o._count._all])), pendingSubmissions: submissions, ledger: reconcile };
}

// ---------------------------------------------------------------------------
// Users
// ---------------------------------------------------------------------------
export interface UserListFilters {
  q?: string;
  status?: string;
  segment?: string;
  page?: number;
  pageSize?: number;
}

export async function listUsersAdmin(f: UserListFilters = {}) {
  const pageSize = Math.min(100, Math.max(5, f.pageSize ?? 25));
  const page = Math.max(1, f.page ?? 1);
  const where: Prisma.UserWhereInput = {};
  if (f.status && f.status !== "all") where.status = f.status as never;
  if (f.segment === "qualified") where.qualifiedAt = { not: null };
  else if (f.segment === "referrers") where.directReferralCount = { gt: 0 };
  else if (f.segment === "new") where.createdAt = { gte: new Date(Date.now() - 7 * DAY) };
  if (f.q) {
    const q = f.q.trim().slice(0, 64);
    const or: Prisma.UserWhereInput[] = [
      { username: { contains: q.replace(/^@/, ""), mode: "insensitive" } },
      { firstName: { contains: q, mode: "insensitive" } },
      { lastName: { contains: q, mode: "insensitive" } },
      { referralCode: { equals: q.toUpperCase() } },
      { id: q.length >= 20 ? q : undefined },
    ];
    if (/^\d{3,20}$/.test(q)) or.push({ telegramId: BigInt(q) });
    where.OR = or.filter(Boolean) as Prisma.UserWhereInput[];
  }
  const [rows, total] = await Promise.all([
    prisma.user.findMany({ where, orderBy: { createdAt: "desc" }, skip: (page - 1) * pageSize, take: pageSize, select: { id: true, telegramId: true, username: true, firstName: true, lastName: true, languageCode: true, photoUrl: true, status: true, statusReason: true, referralCode: true, referrerId: true, directReferralCount: true, qualifiedAt: true, welcomeGiftAt: true, lastSeenAt: true, createdAt: true, updatedAt: true } }),
    prisma.user.count({ where }),
  ]);
  const accounts = rows.length
    ? await prisma.account.groupBy({ by: ["userId", "kind"], where: { userId: { in: rows.map((r) => r.id) } }, _sum: { balance: true } })
    : [];
  const bal = new Map<string, { main: bigint; frozen: bigint }>();
  for (const a of accounts) {
    if (!a.userId) continue;
    const cur = bal.get(a.userId) ?? { main: 0n, frozen: 0n };
    if (a.kind === "MAIN") cur.main = a._sum.balance ?? 0n;
    if (a.kind === "FROZEN") cur.frozen = a._sum.balance ?? 0n;
    bal.set(a.userId, cur);
  }
  return {
    items: rows.map((u) => ({ ...u, balances: bal.get(u.id) ?? { main: 0n, frozen: 0n } })),
    total,
    page,
    pageSize,
  };
}

export async function userDetailAdmin(id: string) {
  const user = await prisma.user.findUnique({
    where: { id },
    select: {
      id: true, telegramId: true, username: true, firstName: true, lastName: true, languageCode: true, photoUrl: true,
      status: true, statusReason: true, referralCode: true, referrerId: true, directReferralCount: true,
      qualifiedAt: true, welcomeGiftAt: true, lastSeenAt: true, createdAt: true, updatedAt: true,
      accounts: { select: { kind: true, balance: true } },
      farm: { select: { rateMilliPerHour: true, paused: true, pausedReason: true, totalClaimed: true, claimCount: true, lastClaimAt: true } },
      referrer: { select: { id: true, username: true, firstName: true } },
    },
  });
  if (!user) throw notFound("User not found.");
  const [history, submissions, refsOut, refsIn, tickets, gifts, tree] = await Promise.all([
    userHistory(id, { limit: 25 }),
    prisma.taskSubmission.findMany({ where: { userId: id }, orderBy: { createdAt: "desc" }, take: 10, include: { task: { select: { title: true, reward: true } } } }),
    prisma.referral.findMany({ where: { referrerId: id, level: 1 }, orderBy: { createdAt: "desc" }, take: 10, include: { referred: { select: { id: true, username: true, firstName: true, qualifiedAt: true } } } }),
    prisma.referral.findFirst({ where: { referredId: id, level: 1 }, include: { referrer: { select: { id: true, username: true, firstName: true } } } }),
    prisma.supportTicket.findMany({ where: { userId: id }, orderBy: { lastMessageAt: "desc" }, take: 5, select: { id: true, subject: true, status: true, lastMessageAt: true } }),
    prisma.giftClaim.findMany({ where: { userId: id }, orderBy: { createdAt: "desc" }, take: 10, include: { campaign: { select: { title: true, kind: true } } } }),
    referralTreeForUser(id),
  ]);
  const qualifiedRefs = await prisma.referral.count({ where: { referrerId: id, level: 1, referred: { qualifiedAt: { not: null } } } });
  return { ...user, displayName: displayName(user), history, submissions, refsOut, refsIn, tickets, gifts, tree, stats: { referrals: user.directReferralCount, qualifiedReferrals: qualifiedRefs } };
}

export async function withdrawalReviewAdmin(id: string) {
  const withdrawal = await prisma.usdtWithdrawalRequest.findUnique({
    where: { id },
    select: {
      id: true, userId: true, amount: true, destination: true, network: true, status: true,
      txHash: true, requestedAt: true, approvedAt: true, sentAt: true, rejectedAt: true,
      rejectionReason: true, createdAt: true, updatedAt: true,
      actions: { orderBy: { createdAt: "desc" }, take: 25, select: { id: true, action: true, reason: true, txHash: true, createdAt: true, adminId: true } },
    },
  });
  if (!withdrawal) throw notFound("Withdrawal request not found.");
  const [user, balance, deposits, withdrawals, depositTotals, withdrawalTotals, completedTransactions] = await Promise.all([
    prisma.user.findUnique({ where: { id: withdrawal.userId }, select: { id: true, telegramId: true, username: true, firstName: true, lastName: true, status: true, statusReason: true, createdAt: true } }),
    prisma.usdtBalance.findUnique({ where: { userId: withdrawal.userId } }),
    prisma.usdtDeposit.findMany({ where: { userId: withdrawal.userId }, orderBy: { createdAt: "desc" }, take: 25, select: { id: true, network: true, txHash: true, amount: true, confirmedAt: true, createdAt: true } }),
    prisma.usdtWithdrawalRequest.findMany({ where: { userId: withdrawal.userId }, orderBy: { createdAt: "desc" }, take: 25, select: { id: true, amount: true, destination: true, network: true, status: true, txHash: true, requestedAt: true, createdAt: true } }),
    prisma.usdtDeposit.aggregate({ where: { userId: withdrawal.userId }, _sum: { amount: true }, _count: { _all: true } }),
    prisma.usdtWithdrawalRequest.groupBy({ by: ["status"], where: { userId: withdrawal.userId }, _sum: { amount: true }, _count: { _all: true } }),
    prisma.usdtWithdrawalRequest.count({ where: { userId: withdrawal.userId, status: "SENT" } }),
  ]);
  if (!user) throw notFound("User not found.");
  const amount = withdrawal.amount;
  const fee = new Prisma.Decimal(0);
  return {
    withdrawal: { ...withdrawal, amount: amount.toString(), fee: fee.toString(), expectedReceivingAmount: amount.minus(fee).toString() },
    user: { ...user, telegramId: user.telegramId.toString(), displayName: displayName(user) },
    balance: balance ? { depositedBalance: balance.depositedBalance.toString(), profitBalance: balance.profitBalance.toString(), reservedProfitBalance: balance.reservedProfitBalance.toString(), availableBalance: balance.depositedBalance.plus(balance.profitBalance).minus(balance.reservedProfitBalance).toString() } : { depositedBalance: "0", profitBalance: "0", reservedProfitBalance: "0", availableBalance: "0" },
    deposits: deposits.map((d) => ({ ...d, amount: d.amount.toString() })),
    withdrawals: withdrawals.map((w) => ({ ...w, amount: w.amount.toString() })),
    totals: {
      deposits: { amount: depositTotals._sum.amount?.toString() ?? "0", count: depositTotals._count._all },
      withdrawals: { amount: withdrawalTotals.filter((x) => x.status === "SENT").reduce((n, x) => n.plus(x._sum.amount ?? 0), new Prisma.Decimal(0)).toString(), count: withdrawalTotals.filter((x) => x.status === "SENT").reduce((n, x) => n + x._count._all, 0) },
      pendingWithdrawalAmount: withdrawalTotals.filter((x) => x.status === "PENDING" || x.status === "APPROVED").reduce((n, x) => n.plus(x._sum.amount ?? 0), new Prisma.Decimal(0)).toString(),
    },
    completedTransactions,
  };
}

function csvCell(v: unknown): string {
  const s = v === null || v === undefined ? "" : v instanceof Date ? v.toISOString() : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
function toCsv(header: string[], rows: unknown[][]): string {
  return [header.join(","), ...rows.map((r) => r.map(csvCell).join(","))].join("\r\n");
}

export async function exportUsersCsv(f: UserListFilters = {}): Promise<string> {
  const where: Prisma.UserWhereInput = {};
  if (f.status && f.status !== "all") where.status = f.status as never;
  const users = await prisma.user.findMany({ where, orderBy: { createdAt: "desc" }, take: 20000 });
  const accounts = users.length
    ? await prisma.account.groupBy({ by: ["userId", "kind"], where: { userId: { in: users.map((u) => u.id) } }, _sum: { balance: true } })
    : [];
  const bal = new Map<string, { main: bigint; frozen: bigint }>();
  for (const a of accounts) {
    if (!a.userId) continue;
    const cur = bal.get(a.userId) ?? { main: 0n, frozen: 0n };
    if (a.kind === "MAIN") cur.main = a._sum.balance ?? 0n;
    if (a.kind === "FROZEN") cur.frozen = a._sum.balance ?? 0n;
    bal.set(a.userId, cur);
  }
  return toCsv(
    ["id", "telegramId", "username", "firstName", "status", "referralCode", "referrerId", "referrals", "mainPoints", "frozenPoints", "qualifiedAt", "createdAt", "lastSeenAt"],
    users.map((u) => [u.id, u.telegramId, u.username, u.firstName, u.status, u.referralCode, u.referrerId, u.directReferralCount, bal.get(u.id)?.main ?? 0n, bal.get(u.id)?.frozen ?? 0n, u.qualifiedAt, u.createdAt, u.lastSeenAt])
  );
}

export async function exportLedgerCsv(f: { from?: Date; to?: Date; kind?: string; userId?: string } = {}): Promise<string> {
  const where: Prisma.LedgerPostingWhereInput = {};
  if (f.from || f.to) where.createdAt = { ...(f.from ? { gte: f.from } : {}), ...(f.to ? { lte: f.to } : {}) };
  if (f.kind && f.kind !== "all") where.tx = { kind: f.kind as never };
  if (f.userId) where.account = { userId: f.userId };
  const rows = await prisma.ledgerPosting.findMany({
    where,
    orderBy: { createdAt: "desc" },
    take: 50000,
    include: { tx: { select: { kind: true, memo: true, idempotencyKey: true } }, account: { select: { kind: true, userId: true, systemKey: true } } },
  });
  return toCsv(
    ["txId", "kind", "createdAt", "accountKind", "userId", "systemKey", "delta", "balanceAfter", "memo"],
    rows.map((r) => [r.txId, r.tx.kind, r.createdAt, r.account.kind, r.account.userId, r.account.systemKey, r.delta, r.balanceAfter, r.tx.memo])
  );
}

// ---------------------------------------------------------------------------
// Staff
// ---------------------------------------------------------------------------
export const staffCreateSchema = z.object({
  email: z.string().trim().email().max(200),
  name: z.string().trim().min(2).max(80),
  role: z.enum(["SUPER_ADMIN", "TASK_MANAGER", "MARKETING", "SUPPORT", "ANALYST"]),
  password: z.string().min(10).max(200),
  telegramId: z.string().regex(/^\d{5,20}$/).nullish(),
});
export const staffUpdateSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  role: z.enum(["SUPER_ADMIN", "TASK_MANAGER", "MARKETING", "SUPPORT", "ANALYST"]).optional(),
  isActive: z.boolean().optional(),
  password: z.string().min(10).max(200).optional(),
  telegramId: z.string().regex(/^\d{5,20}$/).nullish(),
});

async function activeSuperAdmins(excludeId?: string): Promise<number> {
  return prisma.adminUser.count({ where: { role: "SUPER_ADMIN", isActive: true, ...(excludeId ? { id: { not: excludeId } } : {}) } });
}

export async function listStaff() {
  return prisma.adminUser.findMany({ orderBy: [{ isActive: "desc" }, { createdAt: "asc" }], select: { id: true, email: true, name: true, role: true, isActive: true, telegramId: true, lastLoginAt: true, createdAt: true } });
}

export async function createStaff(actor: Actor, input: unknown) {
  const r = staffCreateSchema.safeParse(input);
  if (!r.success) throw validationError(r.error.issues[0]?.message ?? "Invalid staff data", r.error.flatten());
  const p = passwordProblem(r.data.password);
  if (p) throw validationError(p);
  const email = r.data.email.toLowerCase();
  const exists = await prisma.adminUser.findUnique({ where: { email } });
  if (exists) throw conflict("A staff account with that email already exists.");
  const created = await prisma.adminUser.create({
    data: { email, name: r.data.name, role: r.data.role, passwordHash: await hashPassword(r.data.password), telegramId: r.data.telegramId ? BigInt(r.data.telegramId) : null },
  });
  await writeAudit(prisma, { actorType: "ADMIN", actorId: actor.id, actorLabel: actor.label, actorAdminId: actor.id, action: "staff.created", entityType: "AdminUser", entityId: created.id, after: { email, name: created.name, role: created.role }, ip: actor.ip });
  return { id: created.id };
}

export async function updateStaff(actor: Actor, id: string, input: unknown) {
  const r = staffUpdateSchema.safeParse(input);
  if (!r.success) throw validationError(r.error.issues[0]?.message ?? "Invalid staff data", r.error.flatten());
  const patch = r.data;
  const cur = await prisma.adminUser.findUnique({ where: { id } });
  if (!cur) throw notFound("Staff account not found.");
  if (id === actor.id && (patch.isActive === false || (patch.role && patch.role !== "SUPER_ADMIN"))) throw badRequest("You can't deactivate or demote your own account.");
  const willDemote = (patch.role && patch.role !== cur.role && cur.role === "SUPER_ADMIN" && patch.role !== "SUPER_ADMIN") || patch.isActive === false;
  if (willDemote && cur.role === "SUPER_ADMIN" && (await activeSuperAdmins(id)) === 0) throw conflict("At least one active Super Admin is required.");
  const data: Prisma.AdminUserUpdateInput = {};
  if (patch.name !== undefined) data.name = patch.name;
  if (patch.role !== undefined) data.role = patch.role as AdminRole;
  if (patch.isActive !== undefined) data.isActive = patch.isActive;
  if (patch.telegramId !== undefined) data.telegramId = patch.telegramId ? BigInt(patch.telegramId) : null;
  if (patch.password) {
    const p = passwordProblem(patch.password);
    if (p) throw validationError(p);
    data.passwordHash = await hashPassword(patch.password);
    await prisma.adminSession.updateMany({ where: { adminId: id, revokedAt: null }, data: { revokedAt: new Date() } });
  }
  if (patch.isActive === false) await prisma.adminSession.updateMany({ where: { adminId: id, revokedAt: null }, data: { revokedAt: new Date() } });
  await prisma.adminUser.update({ where: { id }, data });
  await writeAudit(prisma, { actorType: "ADMIN", actorId: actor.id, actorLabel: actor.label, actorAdminId: actor.id, action: "staff.updated", entityType: "AdminUser", entityId: id, before: { role: cur.role, isActive: cur.isActive, name: cur.name }, after: { role: data.role ?? cur.role, isActive: data.isActive ?? cur.isActive, name: data.name ?? cur.name, passwordChanged: !!patch.password }, ip: actor.ip });
}

// ---------------------------------------------------------------------------
// Audit
// ---------------------------------------------------------------------------
export async function auditList(f: { q?: string; actorType?: string; action?: string; entityType?: string; entityId?: string; from?: Date; to?: Date; page?: number; pageSize?: number } = {}) {
  const pageSize = Math.min(100, Math.max(5, f.pageSize ?? 25));
  const page = Math.max(1, f.page ?? 1);
  const where: Prisma.AuditLogWhereInput = {};
  if (f.actorType && f.actorType !== "all") where.actorType = f.actorType;
  if (f.action) where.action = { contains: f.action, mode: "insensitive" };
  if (f.entityType) where.entityType = f.entityType;
  if (f.entityId) where.entityId = f.entityId;
  if (f.q) where.OR = [{ actorLabel: { contains: f.q, mode: "insensitive" } }, { entityId: f.q }, { action: { contains: f.q, mode: "insensitive" } }];
  if (f.from || f.to) where.createdAt = { ...(f.from ? { gte: f.from } : {}), ...(f.to ? { lte: f.to } : {}) };
  const [items, total] = await Promise.all([
    prisma.auditLog.findMany({ where, orderBy: { createdAt: "desc" }, skip: (page - 1) * pageSize, take: pageSize }),
    prisma.auditLog.count({ where }),
  ]);
  return { items, total, page, pageSize };
}

export { ADMIN_ROLES };
