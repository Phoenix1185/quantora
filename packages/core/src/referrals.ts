import { prisma, Prisma, type Tx } from "./db";
import { AppError } from "./errors";
import { getConfig } from "./settings";
import { postLedger } from "./ledger";
import { enqueueNotification, botUrl } from "./outbox";
import { writeAudit } from "./audit";
import { startOfUtcDay, displayName, formatPoints, parseQuant } from "./utils";

export const REFERRAL_DISCLAIMER =
  "Referral activity credits eligible QUANT rewards after qualification. Self-referrals, duplicate accounts and circular chains are blocked.";

export interface QualificationResult {
  credited: boolean;
  totalPoints: bigint;
  levels: { referrerId: string; level: number; points: bigint }[];
}

/**
 * Called after a referred user's first qualifying action (first farm claim or
 * first approved task). Idempotent per user. Must run inside a transaction.
 */
export async function creditReferralQualification(tx: Tx, userId: string): Promise<QualificationResult> {
  const user = await tx.user.findUnique({
    where: { id: userId },
    select: { id: true, qualifiedAt: true, firstName: true, username: true, telegramId: true },
  });
  if (!user) throw new AppError(404, "not_found", "User not found.");
  if (user.qualifiedAt) return { credited: false, totalPoints: 0n, levels: [] };

  const openRisk = await tx.riskEvent.findFirst({ where: { userId, status: "OPEN", severity: { in: ["HIGH", "CRITICAL"] } }, select: { id: true } });
  if (openRisk) {
    await writeAudit(tx, { actorType: "SYSTEM", action: "referral.qualification.held_for_risk", entityType: "User", entityId: userId, after: { riskEventId: openRisk.id } });
    return { credited: false, totalPoints: 0n, levels: [] };
  }

  await tx.user.update({ where: { id: userId }, data: { qualifiedAt: new Date() } });
  const cfg = await getConfig();
  if (!cfg.referrals.enabled) return { credited: false, totalPoints: 0n, levels: [] };

  const rows = await tx.referral.findMany({ where: { referredId: userId, level: 1, rewardedAt: null }, orderBy: { createdAt: "asc" } });
  if (!rows.length) return { credited: false, totalPoints: 0n, levels: [] };

  const ids = rows.map((r) => r.id).sort();
  await tx.$queryRaw(Prisma.sql`SELECT id FROM "Referral" WHERE id IN (${Prisma.join(ids)}) ORDER BY id FOR UPDATE`);

  const todayStart = startOfUtcDay();
  const cap = parseQuant(cfg.referrals.dailyCapPoints);
  const postings: { account: { userId: string; kind: "MAIN" }; delta: bigint }[] = [];
  const levels: { referralId: string; referrerId: string; level: number; points: bigint }[] = [];
  let total = 0n;

  for (const row of rows) {
    const fresh = await tx.referral.findUnique({ where: { id: row.id } });
    if (!fresh || fresh.rewardedAt) continue;
    const levelPoints = parseQuant(cfg.referrals.levels[row.level - 1] ?? 0);
    if (!levelPoints) continue;
    const referrer = await tx.user.findUnique({ where: { id: row.referrerId }, select: { id: true, status: true } });
    if (!referrer || referrer.status !== "ACTIVE") continue;
    const usedAgg = await tx.ledgerPosting.aggregate({
      where: {
        account: { userId: row.referrerId, kind: "MAIN" },
        tx: { kind: "REFERRAL_REWARD", createdAt: { gte: todayStart } },
        delta: { gt: 0 },
      },
      _sum: { delta: true },
    });
    const allowed = cap - (usedAgg._sum.delta ?? 0n);
    if (allowed <= 0n) continue;
    const amount = levelPoints < allowed ? levelPoints : allowed;
    if (amount <= 0n) continue;
    postings.push({ account: { userId: row.referrerId, kind: "MAIN" }, delta: amount });
    levels.push({ referralId: row.id, referrerId: row.referrerId, level: row.level, points: amount });
    total += amount;
  }

  if (!postings.length || total <= 0n) return { credited: false, totalPoints: 0n, levels: [] };

  const res = await postLedger(tx, {
    kind: "REFERRAL_REWARD",
    idempotencyKey: `referral:${userId}`,
    memo: `Referral reward for ${displayName(user)}`,
    refType: "user",
    refId: userId,
    postings: [{ account: { system: "MINT" }, delta: -total }, ...postings],
  });

  const name = displayName(user);
  for (const l of levels) {
    await tx.referral.update({ where: { id: l.referralId }, data: { points: { increment: l.points }, rewardedAt: new Date() } });
    await enqueueNotification(tx, {
      userId: l.referrerId,
      kind: "REFERRAL",
      payload: { points: l.points.toString(), referredName: name, level: l.level },
      dedupeKey: `ref:${l.referralId}`,
    });
  }
  await writeAudit(tx, {
    actorType: "SYSTEM",
    action: "referral.credited",
    entityType: "User",
    entityId: userId,
    after: { total: total.toString(), levels: levels.map((l) => ({ referrerId: l.referrerId, level: l.level, points: l.points.toString() })) },
  });
  return { credited: res.created, totalPoints: total, levels: levels.map((l) => ({ referrerId: l.referrerId, level: l.level, points: l.points })) };
}

export interface ReferralSummary {
  referralCode: string;
  referralLink: string;
  directCount: number;
  qualifiedCount: number;
  pointsEarned: bigint;
  levels: { level: number; points: number; count: number; qualified: number }[];
  recent: {
    id: string;
    level: number;
    name: string;
    username: string | null;
    photoUrl: string | null;
    qualified: boolean;
    points: bigint;
    rewardedAt: Date | null;
    createdAt: Date;
  }[];
  disclaimer: string;
  enabled: boolean;
}

export async function getReferralSummary(userId: string): Promise<ReferralSummary> {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw new AppError(404, "not_found", "User not found.");
  const cfg = await getConfig();
  const [links, recent] = await Promise.all([
    prisma.referral.findMany({ where: { referrerId: userId, level: 1 }, select: { level: true, points: true, rewardedAt: true, referred: { select: { qualifiedAt: true } } } }),
    prisma.referral.findMany({
      where: { referrerId: userId, level: 1 },
      orderBy: { createdAt: "desc" },
      take: 25,
      include: { referred: { select: { firstName: true, username: true, photoUrl: true, qualifiedAt: true } } },
    }),
  ]);
  const byLevel = new Map<number, { count: number; qualified: number; points: bigint }>();
  for (const l of links) {
    const cur = byLevel.get(l.level) ?? { count: 0, qualified: 0, points: 0n };
    cur.count++;
    if (l.referred.qualifiedAt) cur.qualified++;
    cur.points += l.points;
    byLevel.set(l.level, cur);
  }
  const levels = Array.from({ length: Math.max(1, cfg.referrals.levels.length) }, (_, i) => {
    const lvl = i + 1;
    const b = byLevel.get(lvl);
    return { level: lvl, points: cfg.referrals.levels[i] ?? 0, count: b?.count ?? 0, qualified: b?.qualified ?? 0 };
  });
  return {
    referralCode: user.referralCode,
    referralLink: botUrl(user.referralCode),
    directCount: user.directReferralCount,
    qualifiedCount: links.filter((l) => l.referred.qualifiedAt).length,
    pointsEarned: links.reduce((s, l) => s + l.points, 0n),
    levels,
    recent: recent.map((r) => ({
      id: r.id,
      level: r.level,
      name: r.referred.firstName ?? r.referred.username ?? "Member",
      username: r.referred.username,
      photoUrl: r.referred.photoUrl,
      qualified: !!r.referred.qualifiedAt,
      points: r.points,
      rewardedAt: r.rewardedAt,
      createdAt: r.createdAt,
    })),
    disclaimer: REFERRAL_DISCLAIMER,
    enabled: cfg.referrals.enabled,
  };
}

export interface ReferralOverview {
  total: number;
  qualified: number;
  pointsDistributed: bigint;
  byLevel: { level: number; count: number; qualified: number; points: bigint }[];
  topReferrers: { userId: string; name: string; username: string | null; directCount: number; points: bigint }[];
}

export async function referralOverview(): Promise<ReferralOverview> {
  const [total, qualified, agg, groups, tops] = await Promise.all([
    prisma.referral.count({ where: { level: 1 } }),
    prisma.referral.count({ where: { level: 1, referred: { qualifiedAt: { not: null } } } }),
    prisma.referral.aggregate({ where: { level: 1 }, _sum: { points: true } }),
    prisma.referral.groupBy({ by: ["level"], where: { level: 1 }, _count: { _all: true }, _sum: { points: true }, orderBy: { level: "asc" } }),
    prisma.referral.groupBy({ by: ["referrerId"], where: { level: 1 }, _count: { _all: true }, _sum: { points: true }, orderBy: { _sum: { points: "desc" } }, take: 10 }),
  ]);
  const userIds = tops.map((t) => t.referrerId);
  const users = await prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, firstName: true, username: true } });
  const nameOf = new Map(users.map((u) => [u.id, u]));
  const byLevel = await Promise.all(
    groups.map(async (g) => ({
      level: g.level,
      count: g._count._all,
      qualified: await prisma.referral.count({ where: { level: g.level, referred: { qualifiedAt: { not: null } } } }),
      points: g._sum.points ?? 0n,
    }))
  );
  return {
    total,
    qualified,
    pointsDistributed: agg._sum.points ?? 0n,
    byLevel,
    topReferrers: tops.map((t) => {
      const u = nameOf.get(t.referrerId);
      return {
        userId: t.referrerId,
        name: u?.firstName ?? u?.username ?? "Member",
        username: u?.username ?? null,
        directCount: t._count._all,
        points: t._sum.points ?? 0n,
      };
    }),
  };
}

export async function referralTreeForUser(userId: string): Promise<{ level: number; members: { id: string; name: string; username: string | null; joinedAt: Date; qualified: boolean; points: bigint }[] }[]> {
  const rows = await prisma.referral.findMany({
    where: { referrerId: userId, level: 1 },
    orderBy: [{ level: "asc" }, { createdAt: "desc" }],
    take: 300,
    include: { referred: { select: { firstName: true, username: true, createdAt: true, qualifiedAt: true } } },
  });
  const map = new Map<number, { level: number; members: ReferralSummary["recent"] extends never ? never : { id: string; name: string; username: string | null; joinedAt: Date; qualified: boolean; points: bigint }[] }>();
  for (const r of rows) {
    const l = map.get(r.level) ?? { level: r.level, members: [] };
    l.members.push({
      id: r.referredId,
      name: r.referred.firstName ?? r.referred.username ?? "Member",
      username: r.referred.username,
      joinedAt: r.referred.createdAt,
      qualified: !!r.referred.qualifiedAt,
      points: r.points,
    });
    map.set(r.level, l);
  }
  return Array.from(map.values()).sort((a, b) => a.level - b.level);
}

export { formatPoints };
