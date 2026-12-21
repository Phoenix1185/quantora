import { z } from "zod";
import { prisma, type Tx } from "./db";
import { writeAudit } from "./audit";
import { parseQuant } from "./utils";

const usdtRateSchema = z.string().regex(/^0(?:\.\d{1,8})?$/, "Use a decimal daily rate between 0 and 1.");

export const configSchema = z.object({
  welcomePoints: z.number().min(0).max(10000).default(0),
  farm: z
    .object({
      enabled: z.boolean().default(true),
      ratePointsPerHour: z.number().min(0).max(1000).default(12),
      maxAccrualHours: z.number().min(1).max(168).default(24),
      minClaimIntervalMinutes: z.number().int().min(0).max(1440).default(5),
      minClaimPoints: z.number().min(0).max(1_000_000).default(1),
      dailyCapPoints: z.number().min(0).max(1_000_000).default(500),
      requiresCompulsoryTasks: z.boolean().default(false),
      usdtDailyProfitRate: usdtRateSchema.default("0.0002"),
    })
    .default({}),
  referrals: z
    .object({
      enabled: z.boolean().default(true),
      levels: z.array(z.number().min(0).max(10000)).max(5).default([25]).transform((values) => [values[0] ?? 25]),
      dailyCapPoints: z.number().min(0).max(100_000).default(200),
    })
    .default({}),
  gifts: z
    .object({
      enabled: z.boolean().default(true),
      dailyGiftPoints: z.number().min(0).max(10000).default(0.05),
      dailyGiftRequiresCompulsoryTasks: z.boolean().default(false),
      promoEnabled: z.boolean().default(true),
    })
    .default({}),
  tasks: z
    .object({
      enabled: z.boolean().default(true),
      submissionsPerDayPerUser: z.number().int().min(1).max(500).default(30),
    })
    .default({}),
  trading: z
    .object({
      enabled: z.boolean().default(true),
      previewPaused: z.boolean().default(false),
      pairs: z
        .array(z.string().regex(/^[A-Z0-9]{2,10}\/[A-Z0-9]{2,10}$/))
        .min(1)
        .max(10)
        .default(["QNT/PTS", "AGNT/PTS", "FARM/PTS", "TASK/PTS", "GIFT/PTS"])
        .transform((pairs) => pairs.map((pair) => `${pair.split("/")[0]}/PTS`)),
    })
    .default({}),
  features: z
    .object({
      farm: z.boolean().default(true),
      tasks: z.boolean().default(true),
      friends: z.boolean().default(true),
      gifts: z.boolean().default(true),
      trade: z.boolean().default(true),
    })
    .default({}),
  usdt: z.object({
    deposits: z.object({
      enabled: z.boolean().default(true),
      minimumUsdt: z.string().regex(/^\d+(?:\.\d{1,18})?$/).default("0"),
      maximumUsdt: z.string().regex(/^\d+(?:\.\d{1,18})?$/).default("1000000000000"),
      requiredConfirmations: z.number().int().min(0).max(1000).default(0),
      processingPolicy: z.enum(["immediate", "manual_review"]).default("immediate"),
      combineDeposits: z.boolean().default(false),
    }).default({}),
    withdrawals: z.object({
      enabled: z.boolean().default(true),
      minimumUsdt: z.string().regex(/^\d+(?:\.\d{1,18})?$/).default("0"),
      maximumUsdt: z.string().regex(/^\d+(?:\.\d{1,18})?$/).default("1000000000000"),
      maxPerUserPerUtcDay: z.number().int().min(0).max(10000).default(0),
      maxDailyAmountUsdt: z.string().regex(/^\d+(?:\.\d{1,18})?$/).default("0"),
      feeMode: z.enum(["fixed", "percentage"]).default("fixed"),
      feeAmountUsdt: z.string().regex(/^\d+(?:\.\d{1,18})?$/).default("0"),
      feePercentage: z.string().regex(/^\d+(?:\.\d{1,8})?$/).default("0"),
      cooldownMinutes: z.number().int().min(0).max(10080).default(0),
    }).default({}),
  }).default({}),
  maintenance: z
    .object({
      enabled: z.boolean().default(false),
      message: z.string().max(500).default(""),
    })
    .default({}),
});

export type AppConfig = z.infer<typeof configSchema>;
export type AppConfigPatch = z.input<typeof configSchema>;

export const CONFIG_KEY = "config";
export const DEFAULT_CONFIG: AppConfig = configSchema.parse({});

let cache: { value: AppConfig; at: number } | null = null;
const CACHE_MS = 10_000;

export function invalidateConfigCache(): void {
  cache = null;
}

export async function getConfig(): Promise<AppConfig> {
  const now = Date.now();
  if (cache && now - cache.at < CACHE_MS) return cache.value;
  const row = await prisma.appSetting.findUnique({ where: { key: CONFIG_KEY } });
  const parsed = row ? configSchema.safeParse(row.value) : null;
  const value = parsed?.success ? parsed.data : DEFAULT_CONFIG;
  cache = { value, at: now };
  return value;
}

/** Strict deep merge of a patch onto the current config, validated by zod. */
export async function updateConfig(
  patch: AppConfigPatch,
  adminId: string | null,
  opts: { tx?: Tx; ip?: string } = {}
): Promise<AppConfig> {
  const db = opts.tx ?? prisma;
  const row = await db.appSetting.findUnique({ where: { key: CONFIG_KEY } });
  const current = row ? (configSchema.safeParse(row.value).data ?? DEFAULT_CONFIG) : DEFAULT_CONFIG;
  const merged = deepMerge(structuredClone(current), patch as Record<string, unknown>);
  const next = configSchema.parse(merged);
  await db.appSetting.upsert({
    where: { key: CONFIG_KEY },
    update: { value: next as unknown as object, updatedById: adminId },
    create: { key: CONFIG_KEY, value: next as unknown as object, updatedById: adminId },
  });
  await writeAudit(db, {
    actorType: adminId ? "ADMIN" : "SYSTEM",
    actorAdminId: adminId,
    action: "settings.update",
    entityType: "AppSetting",
    entityId: CONFIG_KEY,
    before: current,
    after: next,
    ip: opts.ip,
  });
  invalidateConfigCache();
  await syncSystemGiftCampaigns(next, adminId, db);
  return next;
}

function deepMerge<T extends Record<string, unknown>>(base: T, patch: Record<string, unknown>): T {
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) continue;
    const existing = base[k];
    if (v && typeof v === "object" && !Array.isArray(v) && existing && typeof existing === "object" && !Array.isArray(existing)) {
      deepMerge(existing as Record<string, unknown>, v as Record<string, unknown>);
    } else {
      base[k as keyof T] = v as T[keyof T];
    }
  }
  return base;
}

/** The system welcome and daily gift campaigns mirror the settings values. */
async function syncSystemGiftCampaigns(cfg: AppConfig, adminId: string | null, db: Tx | typeof prisma): Promise<void> {
  const welcome = await db.giftCampaign.findFirst({ where: { kind: "WELCOME", isSystem: true } });
  if (welcome) {
    await db.giftCampaign.update({ where: { id: welcome.id }, data: { reward: parseQuant(cfg.welcomePoints) } });
  } else {
    await db.giftCampaign.create({
      data: {
        title: "Welcome gift",
        description: "Points added to your account when you join QUANTORA.",
        kind: "WELCOME",
        reward: parseQuant(cfg.welcomePoints),
        isSystem: true,
        isActive: true,
        createdById: adminId,
      },
    });
  }
  const daily = await db.giftCampaign.findFirst({ where: { kind: "DAILY", isSystem: true } });
  if (daily) {
    await db.giftCampaign.update({ where: { id: daily.id }, data: { reward: parseQuant(cfg.gifts.dailyGiftPoints) } });
  } else {
    await db.giftCampaign.create({
      data: {
        title: "Daily gift",
        description: "Claim free QUANT points once every UTC day.",
        kind: "DAILY",
        reward: parseQuant(cfg.gifts.dailyGiftPoints),
        isSystem: true,
        isActive: true,
        createdById: adminId,
      },
    });
  }
}

export async function ensureSystemCampaigns(adminId: string | null = null): Promise<void> {
  const cfg = await getConfig();
  await syncSystemGiftCampaigns(cfg, adminId, prisma);
}
