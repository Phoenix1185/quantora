import { createHmac } from "node:crypto";
import { prisma } from "./db";
import { writeAudit } from "./audit";
import { enqueueNotification } from "./outbox";

const WINDOW_MS = 24 * 60 * 60 * 1000;
const OVERLAP_WINDOW_MS = 10 * 60 * 1000;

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
  const overlapSince = new Date(Date.now() - OVERLAP_WINDOW_MS);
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
    select: { userId: true, ipHash: true, userAgentHash: true, deviceHash: true, createdAt: true },
  });
  const relatedIds = [...new Set(matches.map((m) => m.userId))];
  if (!relatedIds.length) return;
  const recentDismissals = await prisma.riskEvent.findMany({ where: { status: "DISMISSED", userId: { in: [userId, ...relatedIds] } }, orderBy: { reviewedAt: "desc" }, take: 20, select: { reviewedAt: true } });
  const releasedAt = recentDismissals.find((event) => event.reviewedAt)?.reviewedAt ?? null;
  const overlapMatches = matches.filter((match) => match.createdAt >= overlapSince && (!releasedAt || match.createdAt > releasedAt));
  const overlapRelatedIds = [...new Set(overlapMatches.map((m) => m.userId))];

  const current = await prisma.user.findUnique({ where: { id: userId }, select: { referrerId: true, createdAt: true } });
  const related = await prisma.user.findMany({ where: { id: { in: relatedIds } }, select: { id: true, referrerId: true, createdAt: true, status: true } });
  const sameDevice = matches.some((m) => deviceHash && m.deviceHash === deviceHash);
  const sameIp = matches.some((m) => ipHash && m.ipHash === ipHash);
  const sameAgent = matches.some((m) => userAgentHash && m.userAgentHash === userAgentHash);
  const overlapSameDevice = overlapMatches.some((m) => deviceHash && m.deviceHash === deviceHash);
  const overlapSameIp = overlapMatches.some((m) => ipHash && m.ipHash === ipHash);
  const overlapSameAgent = overlapMatches.some((m) => userAgentHash && m.userAgentHash === userAgentHash);
  const sameReferrer = !!current?.referrerId && related.some((u) => u.referrerId === current.referrerId);
  let score = 0;
  if (sameDevice) score += 45;
  if (sameIp) score += 20;
  if (sameAgent) score += 15;
  if (sameReferrer) score += 25;
  if (relatedIds.length >= 3) score += 20;
  // Historical evidence is useful for review, but automatic enforcement must
  // require fresh co-presence. This prevents A from being re-frozen merely
  // because B used the device sometime before an admin released both users.
  const autoBlock = overlapSameDevice && overlapSameIp && overlapSameAgent && overlapRelatedIds.length >= 1;
  const severity = autoBlock || score >= 85 ? "CRITICAL" : score >= 60 ? "HIGH" : score >= 35 ? "MEDIUM" : "LOW";
  if (score < 35) return;

  const type = sameReferrer ? "REFERRAL_CLUSTER" : "SHARED_ACCESS_SIGNAL";
  const duplicate = await prisma.riskEvent.findFirst({ where: { userId, type, status: "OPEN", createdAt: { gte: since } }, select: { id: true, evidence: true } });
  if (duplicate) {
    // An open event is only a burst-control record while its affected accounts
    // remain suspended. Admin release must not act as a permanent whitelist:
    // once an account is active again, the next confirmed signal creates a new
    // historical event and runs enforcement again.
    const previousEvidence = duplicate.evidence && typeof duplicate.evidence === "object" && !Array.isArray(duplicate.evidence) ? duplicate.evidence as { relatedUserIds?: unknown } : {};
    const previousIds = [...new Set([userId, ...(Array.isArray(previousEvidence.relatedUserIds) ? previousEvidence.relatedUserIds.filter((value): value is string => typeof value === "string" && value.length > 0) : [])])];
    const previousUsers = await prisma.user.findMany({ where: { id: { in: previousIds } }, select: { id: true, status: true } });
    if (previousUsers.length === previousIds.length && previousUsers.every((user) => user.status === "SUSPENDED")) return;
  }
  const evidence = { score, relatedUserIds: relatedIds, signals: { sameDevice, sameIp, sameAgent, sameReferrer, overlapWindowMinutes: OVERLAP_WINDOW_MS / 60000, overlapSameDevice, overlapSameIp, overlapSameAgent }, windowHours: 24, referralRewardsHeld: score >= 60, automaticBlock: autoBlock };
  await prisma.$transaction(async (tx) => {
    const riskEvent = await tx.riskEvent.create({ data: { userId, type, severity, score, evidence } });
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
        await enqueueNotification(tx, { userId: blockedId, kind: "SECURITY", payload: { body: "Account restricted, rule violation: only one account per person is allowed. Contact support if you believe this is incorrect." }, dedupeKey: `risk-block:${riskEvent.id}:${blockedId}` });
        await writeAudit(tx, { actorType: "SYSTEM", action: "user.status.suspended.automatic", entityType: "User", entityId: blockedId, after: { reason: "Suspicious multi-account cluster detected.", score, relatedUserIds: blockedIds } });
      }
    }
  });
}

export async function riskEventsForUser(userId: string) {
  return prisma.riskEvent.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, take: 50 });
}

export async function openRiskEvents(limit = 100) {
  const openEvents = await prisma.riskEvent.findMany({ where: { status: "OPEN" }, orderBy: [{ severity: "desc" }, { createdAt: "asc" }], take: Math.min(200, limit), include: { user: { select: { id: true, telegramId: true, username: true, firstName: true, status: true, referralCode: true } } } });
  if (!openEvents.length) return [];

  type RiskRow = (typeof openEvents)[number];
  type Evidence = { relatedUserIds?: unknown };
  const membersFor = (event: RiskRow) => {
    const evidence = event.evidence && typeof event.evidence === "object" && !Array.isArray(event.evidence) ? event.evidence as Evidence : {};
    return new Set([event.userId, ...(Array.isArray(evidence.relatedUserIds) ? evidence.relatedUserIds.filter((id): id is string => typeof id === "string" && id.length > 0) : [])]);
  };
  const allIds = [...new Set(openEvents.flatMap((event) => [...membersFor(event)]))];
  const historicalEvents = await prisma.riskEvent.findMany({ orderBy: { createdAt: "desc" }, include: { user: { select: { id: true, telegramId: true, username: true, firstName: true, status: true, referralCode: true } } } });
  const allEvents = [...historicalEvents];
  for (const event of openEvents) if (!allEvents.some((candidate) => candidate.id === event.id)) allEvents.push(event);

  const clusters: Array<{ members: Set<string>; openEvents: RiskRow[] }> = [];
  for (const event of openEvents) {
    const members = membersFor(event);
    const matching = clusters.filter((cluster) => [...members].some((id) => cluster.members.has(id)));
    if (!matching.length) clusters.push({ members, openEvents: [event] });
    else {
      const target = matching[0];
      for (const match of matching.slice(1)) { for (const id of match.members) target.members.add(id); target.openEvents.push(...match.openEvents); clusters.splice(clusters.indexOf(match), 1); }
      for (const id of members) target.members.add(id);
      target.openEvents.push(event);
    }
  }

  const memberIds = [...new Set(clusters.flatMap((cluster) => [...cluster.members]))];
  const [users, signals] = await Promise.all([
    prisma.user.findMany({ where: { id: { in: memberIds } }, select: { id: true, telegramId: true, username: true, firstName: true, status: true, referralCode: true } }),
    prisma.accessSignal.findMany({ where: { userId: { in: memberIds }, createdAt: { gte: new Date(Date.now() - WINDOW_MS) } }, orderBy: { createdAt: "desc" }, select: { userId: true, createdAt: true } }),
  ]);
  const userById = new Map(users.map((user) => [user.id, user]));
  const eventsFor = (cluster: { members: Set<string> }) => allEvents.filter((event) => [...membersFor(event)].some((id) => cluster.members.has(id)));
  return clusters.slice(0, Math.min(200, limit)).map((cluster) => {
    const events = eventsFor(cluster).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    const triggering = cluster.openEvents.slice().sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())[0];
    const clusterSignals = [...cluster.members].map((userId) => {
      const userSignals = signals.filter((signal) => signal.userId === userId);
      return { userId, count: userSignals.length, firstAt: userSignals.at(-1)?.createdAt ?? null, lastAt: userSignals[0]?.createdAt ?? null };
    });
    return { ...triggering, user: userById.get(triggering.userId) ?? triggering.user, memberIds: [...cluster.members], members: [...cluster.members].map((id) => userById.get(id)).filter(Boolean), eventCount: events.length, firstDetectedAt: events.at(-1)?.createdAt ?? triggering.createdAt, lastDetectedAt: events[0]?.createdAt ?? triggering.createdAt, accessSignals: clusterSignals, events };
  });
}

export async function reviewRiskEvent(actor: { id: string; label: string; ip?: string }, id: string, status: "REVIEWED" | "DISMISSED" | "CONFIRMED", note: string) {
  const event = await prisma.riskEvent.findUnique({ where: { id } });
  if (!event) throw new Error("Risk event not found.");
  const reviewNote = note.trim().slice(0, 500);
  if (reviewNote.length < 3) throw new Error("Add a review note (at least 3 characters).");
  await prisma.$transaction(async (tx) => {
    await tx.riskEvent.update({ where: { id }, data: { status, reviewNote, reviewedById: actor.id, reviewedAt: new Date() } });

    // Automatic blocking records the related cluster in evidence. A review
    // decision must operate on that same cluster, not only on the account that
    // happened to trigger the signal.
    const evidence = event.evidence && typeof event.evidence === "object" && !Array.isArray(event.evidence) ? event.evidence as { relatedUserIds?: unknown } : {};
    const relatedUserIds = Array.isArray(evidence.relatedUserIds) ? evidence.relatedUserIds.filter((v): v is string => typeof v === "string" && v.length > 0) : [];
    const affectedIds = [...new Set([event.userId, ...relatedUserIds])];
    const affectedUsers = await tx.user.findMany({ where: { id: { in: affectedIds } }, select: { id: true, status: true } });
    const now = new Date();

    if (status === "CONFIRMED") {
      const permanentReason = `Account permanently suspended after abuse review: ${reviewNote}`.slice(0, 280);
      await tx.user.updateMany({ where: { id: { in: affectedIds } }, data: { status: "SUSPENDED", statusReason: permanentReason } });
      await tx.farmState.updateMany({ where: { userId: { in: affectedIds } }, data: { accruedAt: now, profitAccruedAt: now } });
      for (const user of affectedUsers) {
        await enqueueNotification(tx, {
          userId: user.id,
          kind: "SECURITY",
          payload: { body: `Your account has been permanently suspended after review. ${reviewNote} If you believe this is incorrect, contact support.` },
          dedupeKey: `risk-review:${id}:confirmed:${user.id}`,
        });
      }
    } else if (status === "DISMISSED") {
      // Do not release an account that still has another open high-severity
      // risk event. This prevents one dismissed flag from overriding a
      // separate confirmed or unresolved abuse signal.
      const openRisks = await tx.riskEvent.findMany({
        where: { userId: { in: affectedIds }, status: "OPEN", severity: { in: ["HIGH", "CRITICAL"] }, id: { not: id } },
        select: { userId: true },
      });
      const blockedByOtherRisk = new Set(openRisks.map((r) => r.userId));
      const releaseIds = affectedUsers.filter((u) => u.status !== "ACTIVE" && !blockedByOtherRisk.has(u.id)).map((u) => u.id);
      if (releaseIds.length) {
        await tx.user.updateMany({ where: { id: { in: releaseIds } }, data: { status: "ACTIVE", statusReason: null } });
        // The account was paused while under review. Restart from now rather
        // than granting retroactive farm or USDT profit on release.
        await tx.farmState.updateMany({ where: { userId: { in: releaseIds } }, data: { accruedAt: now, profitAccruedAt: now } });
      }
      for (const user of affectedUsers.filter((u) => releaseIds.includes(u.id))) {
        await enqueueNotification(tx, {
          userId: user.id,
          kind: "SECURITY",
          payload: { body: `Your account review is complete and your account has been released. ${reviewNote}` },
          dedupeKey: `risk-review:${id}:dismissed:${user.id}`,
        });
      }
    }

    await writeAudit(tx, { actorType: "ADMIN", actorId: actor.id, actorLabel: actor.label, actorAdminId: actor.id, action: `risk.flag.${status.toLowerCase()}`, entityType: "RiskEvent", entityId: id, before: { status: event.status }, after: { status, note: reviewNote, affectedUserIds: affectedIds }, ip: actor.ip });
  });
}
