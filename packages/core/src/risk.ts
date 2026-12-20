import { createHmac } from "node:crypto";
import { prisma } from "./db";
import { writeAudit } from "./audit";
import { enqueueNotification } from "./outbox";

const WINDOW_MS = 24 * 60 * 60 * 1000;

function signalHash(value: string | null | undefined): string | null {
  if (!value) return null;
  const secret = process.env.RISK_SIGNAL_SECRET || process.env.SESSION_SECRET || "quantora-risk-signal";
  return createHmac("sha256", secret).update(value.slice(0, 512)).digest("hex");
}

export interface AccessContext {
  ip?: string | null;
  userAgent?: string | null;
  deviceId?: string | null;
}

export async function recordAccessSignal(userId: string, context: AccessContext): Promise<void> {
  const ipHash = signalHash(context.ip);
  const userAgentHash = signalHash(context.userAgent);
  const deviceHash = signalHash(context.deviceId);
  if (!ipHash && !userAgentHash && !deviceHash) return;

  const since = new Date(Date.now() - WINDOW_MS);
  await prisma.accessSignal.create({ data: { userId, ipHash, userAgentHash, deviceHash } });
  const matches = await prisma.accessSignal.findMany({
    where: {
      createdAt: { gte: since },
      userId: { not: userId },
      OR: [
        ...(ipHash ? [{ ipHash }] : []),
        ...(userAgentHash ? [{ userAgentHash }] : []),
        ...(deviceHash ? [{ deviceHash }] : []),
      ],
    },
    orderBy: { createdAt: "desc" },
    take: 100,
    select: { userId: true, ipHash: true, userAgentHash: true, deviceHash: true },
  });
  const relatedIds = [...new Set(matches.map((m) => m.userId))];
  if (!relatedIds.length) return;

  const current = await prisma.user.findUnique({ where: { id: userId }, select: { referrerId: true, createdAt: true } });
  const related = await prisma.user.findMany({ where: { id: { in: relatedIds } }, select: { id: true, referrerId: true, createdAt: true, status: true } });
  const sameDevice = matches.some((m) => deviceHash && m.deviceHash === deviceHash);
  const sameIp = matches.some((m) => ipHash && m.ipHash === ipHash);
  const sameAgent = matches.some((m) => userAgentHash && m.userAgentHash === userAgentHash);
  const sameReferrer = !!current?.referrerId && related.some((u) => u.referrerId === current.referrerId);
  let score = 0;
  if (sameDevice) score += 45;
  if (sameIp) score += 20;
  if (sameAgent) score += 15;
  if (sameReferrer) score += 25;
  if (relatedIds.length >= 3) score += 20;
  const autoBlock = sameDevice && sameIp && sameAgent && relatedIds.length >= 1;
  const severity = autoBlock || score >= 85 ? "CRITICAL" : score >= 60 ? "HIGH" : score >= 35 ? "MEDIUM" : "LOW";
  if (score < 35) return;

  const type = sameReferrer ? "REFERRAL_CLUSTER" : "SHARED_ACCESS_SIGNAL";
  const duplicate = await prisma.riskEvent.findFirst({ where: { userId, type, status: "OPEN", createdAt: { gte: since } }, select: { id: true } });
  if (duplicate) return;
  const evidence = { score, relatedUserIds: relatedIds, signals: { sameDevice, sameIp, sameAgent, sameReferrer }, windowHours: 24, referralRewardsHeld: score >= 60, automaticBlock: autoBlock };
  await prisma.$transaction(async (tx) => {
    await tx.riskEvent.create({ data: { userId, type, severity, score, evidence } });
    await writeAudit(tx, { actorType: "SYSTEM", action: "risk.flag.created", entityType: "User", entityId: userId, after: { type, severity, score, evidence } });
    if (autoBlock) {
      const blockedIds = [userId, ...relatedIds];
      await tx.user.updateMany({ where: { id: { in: blockedIds }, status: { not: "SUSPENDED" } }, data: { status: "SUSPENDED", statusReason: "Account restricted, rule violation: only one account per person is allowed. Contact support if you believe this is incorrect." } });
      // Stop both QUANT and USDT farm clocks at automatic suspension. Claims
      // are already blocked by account status; this also prevents accrual from
      // building silently while the account is under review.
      const frozenAt = new Date();
      await tx.farmState.updateMany({ where: { userId: { in: blockedIds } }, data: { accruedAt: frozenAt, profitAccruedAt: frozenAt } });
      await tx.riskEvent.createMany({ data: relatedIds.map((relatedUserId) => ({ userId: relatedUserId, type, severity: "CRITICAL" as const, score, evidence })) });
      for (const blockedId of blockedIds) {
        await enqueueNotification(tx, { userId: blockedId, kind: "SECURITY", payload: { body: "Account restricted, rule violation: only one account per person is allowed. Contact support if you believe this is incorrect." }, dedupeKey: `risk-block:${blockedId}:${type}` });
        await writeAudit(tx, { actorType: "SYSTEM", action: "user.status.suspended.automatic", entityType: "User", entityId: blockedId, after: { reason: "Suspicious multi-account cluster detected.", score, relatedUserIds: blockedIds } });
      }
    }
  });
}

export async function riskEventsForUser(userId: string) {
  return prisma.riskEvent.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, take: 50 });
}

export async function openRiskEvents(limit = 100) {
  return prisma.riskEvent.findMany({ where: { status: "OPEN" }, orderBy: [{ severity: "desc" }, { createdAt: "asc" }], take: Math.min(200, limit), include: { user: { select: { id: true, telegramId: true, username: true, firstName: true, status: true, referralCode: true } } } });
}

export async function reviewRiskEvent(actor: { id: string; label: string; ip?: string }, id: string, status: "REVIEWED" | "DISMISSED" | "CONFIRMED", note: string) {
  const event = await prisma.riskEvent.findUnique({ where: { id } });
  if (!event) throw new Error("Risk event not found.");
  await prisma.$transaction(async (tx) => {
    await tx.riskEvent.update({ where: { id }, data: { status, reviewNote: note.trim().slice(0, 500), reviewedById: actor.id, reviewedAt: new Date() } });
    await writeAudit(tx, { actorType: "ADMIN", actorId: actor.id, actorLabel: actor.label, actorAdminId: actor.id, action: `risk.flag.${status.toLowerCase()}`, entityType: "RiskEvent", entityId: id, before: { status: event.status }, after: { status, note }, ip: actor.ip });
  });
}
