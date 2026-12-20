import { z } from "zod";
import { prisma, Prisma, type Tx } from "./db";
import { AppError, badRequest, conflict, notFound, validationError } from "./errors";
import { getConfig } from "./settings";
import { postLedger } from "./ledger";
import { enqueueNotification } from "./outbox";
import { writeAudit } from "./audit";
import { startOfUtcDay, utcDayKey, normalizePromoCode, parseQuant } from "./utils";
import { getCompulsoryStatus } from "./tasks";
import { requireActiveUser } from "./users";
import { BRAND } from "./generated/brand";

export const GIFTS_DISCLAIMER =
  "Gift campaigns credit eligible QUANT rewards to your account after the campaign rules are met.";

interface GiftCampaignRow {
  id: string;
  title: string;
  description: string | null;
  kind: string;
  reward: bigint;
  code: string | null;
  startsAt: Date | null;
  endsAt: Date | null;
  totalBudget: bigint | null;
  claimedPoints: bigint;
  claimedCount: number;
  perUserLimit: number;
  isActive: boolean;
  isSystem: boolean;
}

function open(c: { isActive: boolean; startsAt: Date | null; endsAt: Date | null }, now = new Date()): boolean {
  return c.isActive && (!c.startsAt || c.startsAt <= now) && (!c.endsAt || c.endsAt >= now);
}

function budgetLeft(c: { totalBudget: bigint | null; claimedPoints: bigint }): bigint | null {
  return c.totalBudget == null ? null : c.totalBudget - c.claimedPoints;
}

export interface GiftListView {
  enabled: boolean;
  welcome: { points: bigint; claimedAt: Date | null };
  daily: {
    id: string;
    title: string;
    description: string | null;
    points: bigint;
    claimedToday: boolean;
    nextAt: Date;
    requiresCompulsoryTasks: boolean;
    compulsoryDone: boolean;
    canClaim: boolean;
    reason: string | null;
  } | null;
  promos: { id: string; title: string; description: string | null; points: bigint; endsAt: Date | null; claimed: boolean }[];
  campaigns: { id: string; title: string; description: string | null; points: bigint; endsAt: Date | null; claimedCount: number; perUserLimit: number; canClaim: boolean; reason: string | null }[];
  disclaimer: string;
}

export async function listGifts(userId: string): Promise<GiftListView> {
  const cfg = await getConfig();
  const now = new Date();
  const all = await prisma.giftCampaign.findMany({ where: { isActive: true }, orderBy: [{ kind: "asc" }, { createdAt: "desc" }], take: 100 });
  const mine = await prisma.giftClaim.findMany({ where: { userId }, select: { campaignId: true, dayKey: true } });
  const mineByCampaign = new Map<string, string[]>();
  for (const m of mine) mineByCampaign.set(m.campaignId, [...(mineByCampaign.get(m.campaignId) ?? []), m.dayKey]);
  const day = utcDayKey(now);
  const welcomeC = all.find((c) => c.kind === "WELCOME" && c.isSystem) ?? null;
  const dailyC = all.find((c) => c.kind === "DAILY" && c.isSystem && open(c, now)) ?? null;
  const compulsory = dailyC && cfg.gifts.dailyGiftRequiresCompulsoryTasks ? await getCompulsoryStatus(userId) : null;
  const claimedToday = dailyC ? (mineByCampaign.get(dailyC.id) ?? []).includes(day) : false;
  const dailyReason = !dailyC ? "No daily gift is active." : !cfg.gifts.enabled ? "Gifts are paused." : claimedToday ? "Already claimed today." : compulsory && !compulsory.allDone ? "Complete the required tasks to unlock today's gift." : null;
  const nextMidnight = new Date(startOfUtcDay(now).getTime() + 86_400_000);

  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { welcomeGiftAt: true } });
  return {
    enabled: cfg.gifts.enabled,
    welcome: { points: welcomeC?.reward ?? parseQuant(cfg.welcomePoints), claimedAt: user.welcomeGiftAt },
    daily: dailyC
      ? {
          id: dailyC.id,
          title: dailyC.title,
          description: dailyC.description,
          points: dailyC.reward,
          claimedToday,
          nextAt: nextMidnight,
          requiresCompulsoryTasks: !!cfg.gifts.dailyGiftRequiresCompulsoryTasks,
          compulsoryDone: compulsory ? compulsory.allDone : true,
          canClaim: dailyReason === null,
          reason: dailyReason,
        }
      : null,
    promos: all
      .filter((c) => c.kind === "PROMO" && open(c, now) && cfg.gifts.promoEnabled)
      .map((c) => ({ id: c.id, title: c.title, description: c.description, points: c.reward, endsAt: c.endsAt, claimed: (mineByCampaign.get(c.id)?.length ?? 0) >= c.perUserLimit })),
    campaigns: all
      .filter((c) => c.kind === "CAMPAIGN" && open(c, now) && cfg.gifts.enabled)
      .map((c) => {
        const n = mineByCampaign.get(c.id)?.length ?? 0;
        const left = budgetLeft(c);
        const reason = n >= c.perUserLimit ? "Claimed" : left !== null && left < c.reward ? "Budget used up" : null;
        return { id: c.id, title: c.title, description: c.description, points: c.reward, endsAt: c.endsAt, claimedCount: n, perUserLimit: c.perUserLimit, canClaim: reason === null, reason };
      }),
    disclaimer: GIFTS_DISCLAIMER,
  };
}

async function grantGift(
  tx: Tx,
  args: { userId: string; campaign: GiftCampaignRow; kind: "DAILY_GIFT" | "PROMO_GIFT" | "CAMPAIGN_GIFT"; idempotencyKey: string; dayKey: string }
): Promise<{ points: bigint; balance: bigint; idempotent: boolean }> {
  const { campaign } = args;
  const key = args.idempotencyKey;
  const existing = await tx.ledgerTx.findUnique({ where: { idempotencyKey: key } });
  if (existing) {
    const acc = await tx.account.findUnique({ where: { userId_kind: { userId: args.userId, kind: "MAIN" } } });
    return { points: campaign.reward, balance: acc?.balance ?? 0n, idempotent: true };
  }
  if (campaign.totalBudget != null && campaign.claimedPoints + campaign.reward > campaign.totalBudget) {
    throw conflict("This gift has no budget left.", "budget_exhausted");
  }
  const res = await postLedger(tx, {
    kind: args.kind,
    idempotencyKey: key,
    memo: `Gift: ${campaign.title}`,
    refType: "gift_campaign",
    refId: campaign.id,
    actorId: args.userId,
    postings: [
      { account: { system: "MINT" }, delta: -campaign.reward },
      { account: { userId: args.userId, kind: "MAIN" }, delta: campaign.reward },
    ],
  });
  await tx.giftClaim.create({ data: { campaignId: campaign.id, userId: args.userId, points: campaign.reward, dayKey: args.dayKey, txId: res.txId } });
  await tx.giftCampaign.update({ where: { id: campaign.id }, data: { claimedCount: { increment: 1 }, claimedPoints: { increment: campaign.reward } } });
  await enqueueNotification(tx, { userId: args.userId, kind: "GIFT", payload: { title: campaign.title, points: campaign.reward.toString() }, dedupeKey: `gift:${res.txId}` });
  const acc = await tx.account.findUniqueOrThrow({ where: { userId_kind: { userId: args.userId, kind: "MAIN" } } });
  await writeAudit(tx, { actorType: "USER", actorId: args.userId, action: "gift.claimed", entityType: "GiftCampaign", entityId: campaign.id, after: { points: campaign.reward.toString(), kind: args.kind } });
  return { points: campaign.reward, balance: acc.balance, idempotent: false };
}

function mapDupGift(err: unknown): never {
  const e = err as { code?: string; meta?: { target?: unknown } };
  if (e?.code === "P2002") {
    const t = e.meta?.target;
    const list = Array.isArray(t) ? t.map(String) : [];
    if (list.includes("dayKey") || list.includes("campaignId")) throw conflict("You've already claimed this gift.", "already_claimed");
    if (list.includes("txId")) throw conflict("Already claimed.", "already_claimed");
  }
  throw err;
}

export async function claimDailyGift(userId: string) {
  const cfg = await getConfig();
  if (!cfg.gifts.enabled || !cfg.features.gifts) throw conflict("Gifts are paused right now.", "gifts_disabled");
  await requireActiveUser(userId);
  const now = new Date();
  const day = utcDayKey(now);
  const campaign = await prisma.giftCampaign.findFirst({ where: { kind: "DAILY", isSystem: true, isActive: true } });
  if (!campaign || !open(campaign, now)) throw notFound("No daily gift is available.");
  if (cfg.gifts.dailyGiftRequiresCompulsoryTasks) {
    const c = await getCompulsoryStatus(userId);
    if (!c.allDone) throw conflict("Complete the required tasks to unlock today's gift.", "compulsory_tasks_required");
  }
  try {
    const res = await prisma.$transaction((tx) =>
      grantGift(tx, { userId, campaign, kind: "DAILY_GIFT", idempotencyKey: `gift:daily:${userId}:${day}`, dayKey: day })
    );
    if (res.idempotent) throw conflict("You've already claimed today's gift. Come back tomorrow.", "already_claimed");
    return res;
  } catch (err) {
    if (err instanceof AppError) throw err;
    mapDupGift(err);
  }
}

export async function redeemPromoCode(userId: string, codeInput: string) {
  const cfg = await getConfig();
  if (!cfg.gifts.enabled || !cfg.gifts.promoEnabled) throw conflict("Promo codes are disabled right now.", "promos_disabled");
  const code = normalizePromoCode(codeInput);
  if (!code) throw badRequest("That promo code doesn't look right.", "invalid_promo_code");
  await requireActiveUser(userId);
  const campaign = await prisma.giftCampaign.findUnique({ where: { code } });
  if (!campaign || campaign.kind !== "PROMO" || !open(campaign)) throw notFound("This promo code is invalid or expired.", "invalid_promo_code");
  try {
    return await prisma.$transaction(async (tx) => {
      const mine = await tx.giftClaim.count({ where: { campaignId: campaign.id, userId } });
      if (mine >= campaign.perUserLimit) throw conflict("You've already used this promo code.", "already_claimed");
      return grantGift(tx, { userId, campaign, kind: "PROMO_GIFT", idempotencyKey: `gift:promo:${userId}:${campaign.id}:${mine}`, dayKey: mine === 0 ? "once" : `once:${mine}` });
    });
  } catch (err) {
    if (err instanceof AppError) throw err;
    mapDupGift(err);
  }
}

export async function claimCampaignGift(userId: string, campaignId: string) {
  const cfg = await getConfig();
  if (!cfg.gifts.enabled) throw conflict("Gifts are paused right now.", "gifts_disabled");
  await requireActiveUser(userId);
  const campaign = await prisma.giftCampaign.findUnique({ where: { id: campaignId } });
  if (!campaign || campaign.kind !== "CAMPAIGN" || !open(campaign)) throw notFound("This gift is not available.");
  try {
    return await prisma.$transaction(async (tx) => {
      const mine = await tx.giftClaim.count({ where: { campaignId, userId } });
      if (mine >= campaign.perUserLimit) throw conflict("You've already claimed this gift.", "already_claimed");
      return grantGift(tx, { userId, campaign, kind: "CAMPAIGN_GIFT", idempotencyKey: `gift:campaign:${userId}:${campaignId}:${mine}`, dayKey: mine === 0 ? "once" : `once:${mine}` });
    });
  } catch (err) {
    if (err instanceof AppError) throw err;
    mapDupGift(err);
  }
}

// ---------------------------------------------------------------------------
// Admin gift management
// ---------------------------------------------------------------------------
export const giftInputSchema = z
  .object({
    title: z.string().trim().min(3).max(120),
    description: z.string().trim().max(1000).nullish(),
    kind: z.enum(["PROMO", "CAMPAIGN"]),
    reward: z.number().min(0.001).max(10000),
    code: z.string().trim().max(32).nullish(),
    startsAt: z.string().datetime({ offset: true }).nullish(),
    endsAt: z.string().datetime({ offset: true }).nullish(),
    totalBudget: z.number().min(0.001).max(1_000_000_000).nullish(),
    perUserLimit: z.number().int().min(1).max(100).default(1),
    isActive: z.boolean().default(true),
  })
  .superRefine((v, ctx) => {
    if (v.kind === "PROMO" && !normalizePromoCode(v.code)) ctx.addIssue({ code: "custom", message: "Promo campaigns need a code (3-32 letters, digits, - or _).", path: ["code"] });
    if (v.startsAt && v.endsAt && new Date(v.endsAt) <= new Date(v.startsAt)) ctx.addIssue({ code: "custom", message: "End date must be after start date.", path: ["endsAt"] });
  });

export type GiftInput = z.input<typeof giftInputSchema>;
type GiftParsed = z.output<typeof giftInputSchema>;

function parseGift(input: GiftInput): GiftParsed {
  const r = giftInputSchema.safeParse(input);
  if (!r.success) throw validationError(r.error.issues[0]?.message ?? "Invalid gift data", r.error.flatten());
  return r.data;
}

function giftData(p: GiftParsed) {
  return {
    title: p.title,
    description: p.description ?? null,
    kind: p.kind,
    reward: parseQuant(p.reward),
    code: p.kind === "PROMO" ? normalizePromoCode(p.code) : null,
    startsAt: p.startsAt ? new Date(p.startsAt) : null,
    endsAt: p.endsAt ? new Date(p.endsAt) : null,
    totalBudget: p.totalBudget != null ? parseQuant(p.totalBudget) : null,
    perUserLimit: p.perUserLimit,
    isActive: p.isActive,
  };
}

export async function createGiftCampaign(actor: { id: string; label: string; ip?: string }, input: GiftInput) {
  const data = giftData(parseGift(input));
  if (data.code) {
    const clash = await prisma.giftCampaign.findUnique({ where: { code: data.code } });
    if (clash) throw conflict("That promo code is already in use.", "code_taken");
  }
  const c = await prisma.giftCampaign.create({ data: { ...data, createdById: actor.id } });
  await writeAudit(prisma, { actorType: "ADMIN", actorId: actor.id, actorLabel: actor.label, actorAdminId: actor.id, action: "gift.created", entityType: "GiftCampaign", entityId: c.id, after: { ...data, reward: data.reward.toString(), totalBudget: data.totalBudget?.toString() ?? null, code: null }, ip: actor.ip });
  return c;
}

export async function updateGiftCampaign(actor: { id: string; label: string; ip?: string }, id: string, patch: Partial<GiftInput>) {
  const cur = await prisma.giftCampaign.findUnique({ where: { id } });
  if (!cur) throw notFound("Gift not found.");
  if (cur.isSystem) throw badRequest("System gifts are managed from Settings (welcome points, daily gift points).");
  const merged = {
    title: cur.title,
    description: cur.description,
    kind: cur.kind,
    reward: Number(cur.reward) / 1000,
    code: cur.code,
    startsAt: cur.startsAt?.toISOString() ?? null,
    endsAt: cur.endsAt?.toISOString() ?? null,
    totalBudget: cur.totalBudget != null ? Number(cur.totalBudget) : null,
    perUserLimit: cur.perUserLimit,
    isActive: cur.isActive,
    ...patch,
  };
  const data = giftData(parseGift(merged as GiftInput));
  if (data.code && data.code !== cur.code) {
    const clash = await prisma.giftCampaign.findUnique({ where: { code: data.code } });
    if (clash) throw conflict("That promo code is already in use.", "code_taken");
  }
  const c = await prisma.giftCampaign.update({ where: { id }, data });
  await writeAudit(prisma, { actorType: "ADMIN", actorId: actor.id, actorLabel: actor.label, actorAdminId: actor.id, action: "gift.updated", entityType: "GiftCampaign", entityId: id, before: { ...cur, reward: cur.reward.toString() }, after: { ...data, reward: data.reward.toString() }, ip: actor.ip });
  return c;
}

export async function setGiftActive(actor: { id: string; label: string; ip?: string }, id: string, isActive: boolean) {
  const cur = await prisma.giftCampaign.findUnique({ where: { id } });
  if (!cur) throw notFound("Gift not found.");
  if (cur.isSystem && !isActive) throw badRequest("Disable gifts globally from Settings instead.");
  const c = await prisma.giftCampaign.update({ where: { id }, data: { isActive } });
  await writeAudit(prisma, { actorType: "ADMIN", actorId: actor.id, actorLabel: actor.label, actorAdminId: actor.id, action: isActive ? "gift.activated" : "gift.paused", entityType: "GiftCampaign", entityId: id, ip: actor.ip });
  return c;
}

export async function listAdminGifts() {
  const now = new Date();
  const items = await prisma.giftCampaign.findMany({ orderBy: [{ isActive: "desc" }, { createdAt: "desc" }], take: 200 });
  return items.map((c) => {
    const left = budgetLeft(c);
    return { ...c, budgetLeft: left, isOpen: open(c, now), codeMasked: c.code ? `${c.code.slice(0, 2)}…` : null };
  });
}

export function giftKindLabel(kind: string): string {
  return kind === "WELCOME" ? "Welcome" : kind === "DAILY" ? "Daily" : kind === "PROMO" ? "Promo code" : "Campaign";
}

export { BRAND as GIFT_BRAND };
export { Prisma };
