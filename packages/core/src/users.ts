import { prisma, type Tx } from "./db";
import { AppError, badRequest, notFound, isUniqueViolation } from "./errors";
import { getConfig, ensureSystemCampaigns } from "./settings";
import { postLedger } from "./ledger";
import { enqueueNotification, botUrl } from "./outbox";
import { writeAudit } from "./audit";
import { generateReferralCode, normalizeReferralCode, truncate, displayName, utcDayKey, parseQuant } from "./utils";
import { agentProfile } from "./market-preview";
import { lifetimeEarned, getBalances } from "./ledger";
import { BRAND } from "./generated/brand";

export interface TelegramProfile {
  telegramId: bigint | string | number;
  username?: string | null;
  firstName?: string | null;
  lastName?: string | null;
  languageCode?: string | null;
  photoUrl?: string | null;
}

export interface GetOrCreateOptions {
  refCode?: string | null;
  via?: "bot" | "miniapp";
  ip?: string;
}

const MAX_CHAIN = 1;

interface SanitizedProfile {
  telegramId: bigint;
  username: string | null;
  firstName: string | null;
  lastName: string | null;
  languageCode: string;
  photoUrl: string | null;
}

function sanitize(profile: TelegramProfile): SanitizedProfile {
  let id: bigint;
  try {
    id = BigInt(profile.telegramId);
  } catch {
    throw badRequest("Invalid Telegram id");
  }
  if (id <= 0n || id > 9_000_000_000_000n) throw badRequest("Invalid Telegram id");
  const username = profile.username && /^[A-Za-z0-9_]{3,32}$/.test(profile.username) ? profile.username : null;
  return {
    telegramId: id,
    username,
    firstName: profile.firstName ? truncate(profile.firstName.trim(), 64) || null : null,
    lastName: profile.lastName ? truncate(profile.lastName.trim(), 64) || null : null,
    languageCode: profile.languageCode && /^[a-z]{2}(-[A-Z]{2})?$/.test(profile.languageCode) ? profile.languageCode : "en",
    photoUrl: profile.photoUrl && /^https:\/\//i.test(profile.photoUrl) && profile.photoUrl.length <= 512 ? profile.photoUrl : null,
  };
}

/** One direct referrer row for the new user. */
async function buildChain(tx: Tx, startReferrerId: string, newUserId: string): Promise<{ referrerId: string; level: number }[]> {
  const rows: { referrerId: string; level: number }[] = [];
  const seen = new Set<string>([newUserId]);
  let currentId: string | null = startReferrerId;
  for (let level = 1; level <= MAX_CHAIN && currentId; level++) {
    if (seen.has(currentId)) break;
    const cur: { id: string; referrerId: string | null; status: string } | null = await tx.user.findUnique({ where: { id: currentId }, select: { id: true, referrerId: true, status: true } });
    if (!cur) break;
    seen.add(cur.id);
    rows.push({ referrerId: cur.id, level });
    currentId = cur.referrerId;
  }
  return rows;
}

export async function getOrCreateUser(profile: TelegramProfile, opts: GetOrCreateOptions = {}): Promise<{ user: Awaited<ReturnType<typeof prisma.user.findUniqueOrThrow>>; created: boolean }> {
  const p = sanitize(profile);
  const existing = await prisma.user.findUnique({ where: { telegramId: p.telegramId } });
  if (existing) {
    const user = await prisma.user.update({
      where: { id: existing.id },
      data: {
        username: p.username,
        firstName: p.firstName,
        lastName: p.lastName,
        languageCode: p.languageCode,
        photoUrl: p.photoUrl,
        lastSeenAt: new Date(),
      },
    });
    return { user, created: false };
  }

  const cfg = await getConfig();
  await ensureSystemCampaigns(null);
  const refCode = normalizeReferralCode(opts.refCode);
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      return await createNewUser(p, refCode, cfg, opts);
    } catch (err) {
      if (isUniqueViolation(err, "telegramId")) {
        const again = await prisma.user.findUniqueOrThrow({ where: { telegramId: p.telegramId } });
        return { user: again, created: false };
      }
      if (isUniqueViolation(err, "referralCode") && attempt < 3) continue;
      throw err;
    }
  }
  throw new AppError(500, "user_create_failed", "Could not create your account. Try again.");
}

async function createNewUser(
  p: SanitizedProfile,
  refCode: string | null,
  cfg: Awaited<ReturnType<typeof getConfig>>,
  opts: GetOrCreateOptions
): Promise<{ user: Awaited<ReturnType<typeof prisma.user.findUniqueOrThrow>>; created: boolean }> {
  return prisma.$transaction(async (tx) => {
    let referrer = null as null | { id: string; referralCode: string; status: string };
    if (refCode) {
      referrer = await tx.user.findUnique({
        where: { referralCode: refCode },
        select: { id: true, referralCode: true, status: true },
      });
      if (referrer && referrer.status !== "ACTIVE") referrer = null;
    }

    const welcomeCampaign = await tx.giftCampaign.findFirst({ where: { kind: "WELCOME", isSystem: true } });
    const welcomePoints = welcomeCampaign ? welcomeCampaign.reward : parseQuant(cfg.welcomePoints);

    const user = await tx.user.create({
      data: {
        telegramId: p.telegramId,
        username: p.username ?? null,
        firstName: p.firstName ?? null,
        lastName: p.lastName ?? null,
        languageCode: p.languageCode ?? "en",
        photoUrl: p.photoUrl ?? null,
        referralCode: generateReferralCode(),
        referrerId: referrer?.id ?? null,
        lastSeenAt: new Date(),
      },
    });

    await tx.account.createMany({
      data: [
        { userId: user.id, kind: "MAIN" },
        { userId: user.id, kind: "FROZEN" },
      ],
      skipDuplicates: true,
    });
    await tx.farmState.create({
      data: { userId: user.id, rateMilliPerHour: BigInt(Math.round(cfg.farm.ratePointsPerHour * 1000)), accruedAt: new Date() },
    });

    // referral chain
    if (referrer) {
      const chain = await buildChain(tx, referrer.id, user.id);
      if (chain.length) {
        await tx.referral.createMany({ data: chain.map((c) => ({ referrerId: c.referrerId, referredId: user.id, level: c.level })) });
        await tx.user.update({ where: { id: referrer.id }, data: { directReferralCount: { increment: 1 } } });
      }
    }

    // welcome gift
    if (welcomePoints > 0n && welcomeCampaign) {
      const res = await postLedger(tx, {
        kind: "WELCOME_GIFT",
        idempotencyKey: `welcome:${user.id}`,
        memo: "Welcome gift",
        postings: [
          { account: { system: "MINT" }, delta: -welcomePoints },
          { account: { userId: user.id, kind: "MAIN" }, delta: welcomePoints },
        ],
      });
      await tx.giftClaim.createMany({
        data: [{ campaignId: welcomeCampaign.id, userId: user.id, points: welcomePoints, dayKey: "once", txId: res.txId }],
        skipDuplicates: true,
      });
      await tx.giftCampaign.update({ where: { id: welcomeCampaign.id }, data: { claimedCount: { increment: 1 }, claimedPoints: { increment: welcomePoints } } });
      await tx.user.update({ where: { id: user.id }, data: { welcomeGiftAt: new Date() } });
      await enqueueNotification(tx, {
        userId: user.id,
        kind: "WELCOME",
        payload: { points: welcomePoints.toString() },
        dedupeKey: `welcome:${user.id}`,
      });
    } else {
      await enqueueNotification(tx, { userId: user.id, kind: "WELCOME", payload: {}, dedupeKey: `welcome:${user.id}` });
    }

    await writeAudit(tx, {
      actorType: "USER",
      actorId: user.id,
      actorLabel: displayName(user),
      action: "user.created",
      entityType: "User",
      entityId: user.id,
      after: { telegramId: user.telegramId.toString(), via: opts.via ?? "miniapp", referrerId: referrer?.id ?? null },
      ip: opts.ip,
    });
    return { user, created: true };
  });
}

export async function requireUser(userId: string) {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw notFound("User not found.");
  return user;
}

export async function requireActiveUser(userId: string) {
  const user = await requireUser(userId);
  if (user.status === "SUSPENDED") throw new AppError(403, "account_suspended", "Your account is suspended.");
  if (user.status === "RESTRICTED") throw new AppError(403, "account_restricted", "Your account is restricted. Contact support.");
  return user;
}

export interface ProfileSummary {
  id: string;
  telegramId: string;
  username: string | null;
  firstName: string | null;
  lastName: string | null;
  displayName: string;
  photoUrl: string | null;
  languageCode: string;
  status: string;
  statusReason: string | null;
  referralCode: string;
  referralLink: string;
  referralCount: number;
  balances: { main: bigint; frozen: bigint; total: bigint };
  lifetimeEarned: bigint;
  agent: ReturnType<typeof agentProfile>;
  createdAt: Date;
  welcomeGiftAt: Date | null;
  qualifiedAt: Date | null;
  botUsername: string;
}

export async function getProfile(userId: string): Promise<ProfileSummary> {
  const user = await requireUser(userId);
  const [balances, earned] = await Promise.all([getBalances(userId), lifetimeEarned(userId)]);
  return {
    id: user.id,
    telegramId: user.telegramId.toString(),
    username: user.username,
    firstName: user.firstName,
    lastName: user.lastName,
    displayName: displayName(user),
    photoUrl: user.photoUrl,
    languageCode: user.languageCode,
    status: user.status,
    statusReason: user.statusReason,
    referralCode: user.referralCode,
    referralLink: botUrl(user.referralCode),
    referralCount: user.directReferralCount,
    balances,
    lifetimeEarned: earned,
    agent: agentProfile(earned),
    createdAt: user.createdAt,
    welcomeGiftAt: user.welcomeGiftAt,
    qualifiedAt: user.qualifiedAt,
    botUsername: (process.env.BOT_USERNAME || BRAND.handle).replace(/^@/, ""),
  };
}

export async function setUserStatus(
  actor: { id: string; label: string; ip?: string },
  userId: string,
  status: "ACTIVE" | "RESTRICTED" | "SUSPENDED",
  reason: string
): Promise<void> {
  if (!reason || reason.trim().length < 3) throw badRequest("Add a short reason (at least 3 characters).");
  const user = await requireUser(userId);
  if (user.status === status) throw badRequest("Account is already in that state.");
  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: userId }, data: { status, statusReason: reason.trim().slice(0, 280) } });
    if (status !== "ACTIVE") {
      const frozenAt = new Date();
      await tx.farmState.updateMany({ where: { userId }, data: { accruedAt: frozenAt, profitAccruedAt: frozenAt } });
    }
    await enqueueNotification(tx, {
      userId,
      kind: "SECURITY",
      payload: {
        body:
          status === "ACTIVE"
            ? "Your account has been restored. Welcome back."
            : status === "RESTRICTED"
              ? `Your account is under review: ${reason.trim()}`
              : `Your account was suspended: ${reason.trim()}`,
      },
    });
    await writeAudit(tx, {
      actorType: "ADMIN",
      actorId: actor.id,
      actorLabel: actor.label,
      actorAdminId: actor.id,
      action: `user.status.${status.toLowerCase()}`,
      entityType: "User",
      entityId: userId,
      before: { status: user.status },
      after: { status, reason: reason.trim() },
      ip: actor.ip,
    });
  });
}

/** Admin list filter helpers live in admin.ts. */
export function dayKey(d: Date = new Date()): string {
  return utcDayKey(d);
}
