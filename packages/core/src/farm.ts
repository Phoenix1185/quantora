import { prisma, Prisma, type Tx } from "./db";
import { AppError, badRequest, conflict } from "./errors";
import { getConfig } from "./settings";
import { postLedger } from "./ledger";
import { enqueueNotification } from "./outbox";
import { writeAudit } from "./audit";
import { startOfUtcDay, parseQuant } from "./utils";
import { getCompulsoryStatus } from "./tasks";
import { creditReferralQualification } from "./referrals";
import { requireUser } from "./users";

const KEY_RE = /^[A-Za-z0-9_-]{8,64}$/;
const MS_PER_HOUR = 3_600_000n;
const MS_PER_DAY = 86_400_000;

export interface Accrual {
  points: bigint;
  remainderMilli: bigint;
  capped: boolean;
  elapsedMs: number;
  effectiveMs: number;
}

/** Pure accrual math: integer milli-points, no floating point drift. */
export function computeAccrual(args: {
  rateMilliPerHour: bigint;
  accruedAt: Date;
  carryMilli: bigint;
  now: Date;
  maxAccrualHours: number;
}): Accrual {
  const elapsedMs = Math.max(0, args.now.getTime() - args.accruedAt.getTime());
  const capMs = Math.max(1, args.maxAccrualHours) * 3_600_000;
  const effectiveMs = Math.min(elapsedMs, capMs);
  const gained = (args.rateMilliPerHour * BigInt(effectiveMs)) / MS_PER_HOUR;
  const milli = args.carryMilli + gained;
  const points = milli / 1000n;
  return { points, remainderMilli: milli - points * 1000n, capped: elapsedMs > capMs, elapsedMs, effectiveMs };
}

export interface FarmView {
  enabled: boolean;
  paused: boolean;
  pausedReason: string | null;
  ratePointsPerHour: number;
  rateMilliPerHour: string;
  accruedAt: Date;
  lastClaimAt: Date | null;
  nextClaimAt: Date | null;
  cooldownMs: number;
  unclaimedPoints: bigint;
  unclaimedMilli: string;
  capped: boolean;
  totalClaimed: bigint;
  claimCount: number;
  claimedToday: bigint;
  dailyCapPoints: number;
  dailyCapRemaining: bigint;
  minClaimPoints: number;
  minClaimIntervalMinutes: number;
  maxAccrualHours: number;
  canClaim: boolean;
  reason: string | null;
  profitReason: string | null;
  requiresCompulsoryTasks: boolean;
  compulsory: { required: number; completed: number; allDone: boolean } | null;
  userStatus: string;
  usdt: {
    totalBalance: string;
    availableWithdrawableBalance: string;
    depositedPrincipal: string;
    accruedProfit: string;
    availableProfit: string;
    reservedProfit: string;
    liveAccruedProfit: string;
    profitBaseBalance: string;
    dailyRate: string;
    hourlyRate: string;
    dailyRateAmount: string;
    thirtyDayRateAmount: string;
    profitAccruedAt: Date;
  };
}

export async function ensureFarmState(userId: string): Promise<void> {
  const cfg = await getConfig();
  await prisma.farmState.upsert({
    where: { userId },
    update: {},
    create: { userId, rateMilliPerHour: BigInt(Math.round(cfg.farm.ratePointsPerHour * 1000)), accruedAt: new Date() },
  });
}

export async function getFarmView(userId: string): Promise<FarmView> {
  const user = await requireUser(userId);
  await ensureFarmState(userId);
  const cfg = await getConfig();
  const farmDailyRate = new Prisma.Decimal(cfg.farm.usdtDailyProfitRate);
  const state = await prisma.farmState.findUniqueOrThrow({ where: { userId } });
  const now = new Date();
  const acc = computeAccrual({ rateMilliPerHour: state.rateMilliPerHour, accruedAt: state.accruedAt, carryMilli: state.carryMilli, now, maxAccrualHours: cfg.farm.maxAccrualHours });
  const [todayAgg, compulsory, usdtBalance, quantAccounts] = await Promise.all([
    prisma.farmClaim.aggregate({ where: { userId, createdAt: { gte: startOfUtcDay(now) } }, _sum: { amount: true } }),
    cfg.farm.requiresCompulsoryTasks ? getCompulsoryStatus(userId) : Promise.resolve(null),
    prisma.usdtBalance.findUnique({ where: { userId } }),
    prisma.account.findMany({ where: { userId, kind: { in: ["MAIN", "FROZEN"] } }, select: { balance: true } }),
  ]);
  const claimedToday = todayAgg._sum.amount ?? 0n;
  const principal = usdtBalance?.depositedBalance ?? new Prisma.Decimal(0);
  const profitBalance = usdtBalance?.profitBalance ?? new Prisma.Decimal(0);
  const reservedProfit = usdtBalance?.reservedProfitBalance ?? new Prisma.Decimal(0);
  const quantMilli = quantAccounts.reduce((sum, account) => sum + account.balance, 0n);
  const quantValue = new Prisma.Decimal(quantMilli.toString()).div(1000);
  const profitBaseBalance = principal.plus(profitBalance).plus(quantValue);
  const profitElapsedMs = Math.max(0, now.getTime() - state.profitAccruedAt.getTime());
  const liveAccruedProfit = user.status === "ACTIVE"
    ? profitBaseBalance.mul(farmDailyRate).mul(new Prisma.Decimal(profitElapsedMs)).div(MS_PER_DAY)
    : new Prisma.Decimal(0);
  const availableProfit = profitBalance.plus(liveAccruedProfit).minus(reservedProfit);
  const availableWithdrawableBalance = principal.plus(profitBalance).plus(liveAccruedProfit).minus(reservedProfit);
  const dailyRateAmount = profitBaseBalance.mul(farmDailyRate);
  const hourlyRateAmount = dailyRateAmount.div(24);
  const dailyCapRemaining = parseQuant(Math.max(0, cfg.farm.dailyCapPoints)) - claimedToday;
  const intervalMs = cfg.farm.minClaimIntervalMinutes * 60_000;
  const nextClaimAt = state.lastClaimAt && intervalMs > 0 ? new Date(state.lastClaimAt.getTime() + intervalMs) : null;
  const cooldownMs = nextClaimAt ? Math.max(0, nextClaimAt.getTime() - now.getTime()) : 0;

  let reason: string | null = null;
  if (user.status !== "ACTIVE") reason = user.status === "SUSPENDED" ? "Your account is suspended." : "Your account is restricted.";
  else if (!cfg.farm.enabled || !cfg.features.farm) reason = "Farming is paused right now.";
  else if (state.paused) reason = state.pausedReason || "Farming is paused on your account.";
  else if (compulsory && !compulsory.allDone) reason = "Complete the required tasks to unlock farming.";
  else if (cooldownMs > 0) reason = "Claim cooldown active.";
  else if (dailyCapRemaining <= 0n) reason = "Daily claim limit reached. Come back tomorrow.";
  else if (acc.points > dailyCapRemaining) reason = null; // partial claim is allowed

  const profitReason = user.status !== "ACTIVE"
    ? (user.status === "SUSPENDED" ? "Your account is suspended." : "Your account is restricted.")
    : !cfg.farm.enabled || !cfg.features.farm
      ? "Farming is paused right now."
      : state.paused
        ? (state.pausedReason || "Farming is paused on your account.")
        : compulsory && !compulsory.allDone
          ? "Complete the required tasks to unlock farming."
          : null;

  const enabled = cfg.farm.enabled && cfg.features.farm;
  return {
    enabled,
    paused: state.paused,
    pausedReason: state.pausedReason,
    ratePointsPerHour: Number(state.rateMilliPerHour) / 1000,
    rateMilliPerHour: state.rateMilliPerHour.toString(),
    accruedAt: state.accruedAt,
    lastClaimAt: state.lastClaimAt,
    nextClaimAt,
    cooldownMs,
    unclaimedPoints: acc.points,
    unclaimedMilli: (acc.points * 1000n + acc.remainderMilli).toString(),
    capped: acc.capped,
    totalClaimed: state.totalClaimed,
    claimCount: state.claimCount,
    claimedToday,
    dailyCapPoints: cfg.farm.dailyCapPoints,
    dailyCapRemaining: dailyCapRemaining > 0n ? dailyCapRemaining : 0n,
    minClaimPoints: cfg.farm.minClaimPoints,
    minClaimIntervalMinutes: cfg.farm.minClaimIntervalMinutes,
    maxAccrualHours: cfg.farm.maxAccrualHours,
    canClaim: reason === null,
    reason,
    profitReason,
    requiresCompulsoryTasks: cfg.farm.requiresCompulsoryTasks,
    compulsory: compulsory ? { required: compulsory.required, completed: compulsory.completed, allDone: compulsory.allDone } : null,
    userStatus: user.status,
    usdt: {
      totalBalance: principal.plus(profitBalance).plus(liveAccruedProfit).toFixed(18),
      availableWithdrawableBalance: availableWithdrawableBalance.lt(0) ? "0" : availableWithdrawableBalance.toFixed(18),
      depositedPrincipal: principal.toFixed(18),
      accruedProfit: profitBalance.toFixed(18),
      availableProfit: availableProfit.lt(0) ? "0" : availableProfit.toFixed(18),
      reservedProfit: reservedProfit.toFixed(18),
      liveAccruedProfit: liveAccruedProfit.toFixed(18),
      profitBaseBalance: profitBaseBalance.toFixed(18),
      dailyRate: farmDailyRate.toFixed(8),
      hourlyRate: hourlyRateAmount.toFixed(18),
      dailyRateAmount: dailyRateAmount.toFixed(18),
      thirtyDayRateAmount: dailyRateAmount.mul(30).toFixed(18),
      profitAccruedAt: state.profitAccruedAt,
    },
  };
}

export interface ClaimResult {
  id: string;
  amount: bigint;
  balance: bigint;
  totalClaimed: bigint;
  ratePointsPerHour: number;
  createdAt: Date;
  idempotent: boolean;
}

export async function claimFarm(userId: string, idempotencyKey: string): Promise<ClaimResult> {
  if (!KEY_RE.test(idempotencyKey)) throw badRequest("Invalid claim key.", "bad_idempotency_key");
  await ensureFarmState(userId);
  const cfg = await getConfig();
  try {
    return await prisma.$transaction(async (tx) => claimLocked(tx, userId, idempotencyKey, cfg));
  } catch (err) {
    if (isDupKey(err)) {
      // extremely rare race on identical key: re-read
      const existing = await prisma.ledgerTx.findUnique({ where: { idempotencyKey: `farm:${userId}:${idempotencyKey}` } });
      if (existing) {
        const claim = await prisma.farmClaim.findUnique({ where: { txId: existing.id } });
        if (claim) {
          const acc = await prisma.account.findUnique({ where: { userId_kind: { userId, kind: "MAIN" } } });
          return { id: claim.id, amount: claim.amount, balance: acc?.balance ?? 0n, totalClaimed: claim.amount, ratePointsPerHour: Number(claim.rateMilliPerHour) / 1000, createdAt: claim.createdAt, idempotent: true };
        }
      }
    }
    throw err;
  }
}

function isDupKey(err: unknown): boolean {
  const e = err as { code?: string; meta?: { target?: unknown } };
  if (!e || e.code !== "P2002") return false;
  const t = e.meta?.target;
  return Array.isArray(t) ? t.includes("idempotencyKey") : true;
}

async function claimLocked(tx: Tx, userId: string, idempotencyKey: string, cfg: Awaited<ReturnType<typeof getConfig>>): Promise<ClaimResult> {
  const locked = await tx.$queryRaw<
    { userId: string; rateMilliPerHour: bigint; accruedAt: Date; carryMilli: bigint; lastClaimAt: Date | null; paused: boolean; pausedReason: string | null; totalClaimed: bigint; claimCount: number }[]
  >(Prisma.sql`SELECT "userId", "rateMilliPerHour", "accruedAt", "carryMilli", "lastClaimAt", paused, "pausedReason", "totalClaimed", "claimCount" FROM "FarmState" WHERE "userId" = ${userId} FOR UPDATE`);
  const state = locked[0];
  if (!state) throw new AppError(404, "not_found", "Farm not found.");

  const user = await tx.user.findUnique({ where: { id: userId }, select: { status: true } });
  if (!user) throw new AppError(404, "not_found", "User not found.");
  if (user.status !== "ACTIVE") throw new AppError(403, "account_locked", "Your account can't claim points right now.");
  if (!cfg.farm.enabled || !cfg.features.farm) throw conflict("Farming is paused right now.", "farm_disabled");
  if (state.paused) throw conflict(state.pausedReason ? `Farming is paused on your account: ${state.pausedReason}` : "Farming is paused on your account.", "farm_paused");

  const ledgerKey = `farm:${userId}:${idempotencyKey}`;
  const existing = await tx.ledgerTx.findUnique({ where: { idempotencyKey: ledgerKey } });
  if (existing) {
    const claim = await tx.farmClaim.findUniqueOrThrow({ where: { txId: existing.id } });
    const acc = await tx.account.findUnique({ where: { userId_kind: { userId, kind: "MAIN" } } });
    return { id: claim.id, amount: claim.amount, balance: acc?.balance ?? 0n, totalClaimed: state.totalClaimed, ratePointsPerHour: Number(claim.rateMilliPerHour) / 1000, createdAt: claim.createdAt, idempotent: true };
  }

  const now = new Date();
  const intervalMs = cfg.farm.minClaimIntervalMinutes * 60_000;
  if (state.lastClaimAt && intervalMs > 0) {
    const wait = state.lastClaimAt.getTime() + intervalMs - now.getTime();
    if (wait > 0) throw conflict(`Claim cooldown active. Try again in ${Math.ceil(wait / 60000)} min.`, "claim_cooldown");
  }
  if (cfg.farm.requiresCompulsoryTasks) {
    const c = await getCompulsoryStatus(userId);
    if (!c.allDone) throw conflict("Complete the required tasks to unlock farming.", "compulsory_tasks_required");
  }

  const acc = computeAccrual({ rateMilliPerHour: state.rateMilliPerHour, accruedAt: state.accruedAt, carryMilli: state.carryMilli, now, maxAccrualHours: cfg.farm.maxAccrualHours });
  if (acc.points <= 0n) throw conflict("Nothing to claim yet. Let it accrue a little longer.", "nothing_to_claim");
  const todayAgg = await tx.farmClaim.aggregate({ where: { userId, createdAt: { gte: startOfUtcDay(now) } }, _sum: { amount: true } });
  const remaining = parseQuant(Math.max(0, cfg.farm.dailyCapPoints)) - (todayAgg._sum.amount ?? 0n);
  if (remaining <= 0n) throw conflict("Daily claim limit reached. Come back tomorrow.", "daily_cap_reached");
  const amount = acc.points < remaining ? acc.points : remaining;
  const res = await postLedger(tx, {
    kind: "FARM_CLAIM",
    idempotencyKey: ledgerKey,
    memo: "Farm claim",
    refType: "user",
    refId: userId,
    actorId: userId,
    postings: [
      { account: { system: "MINT" }, delta: -amount },
      { account: { userId, kind: "MAIN" }, delta: amount },
    ],
  });
  const claim = await tx.farmClaim.create({
    data: { userId, amount, rateMilliPerHour: state.rateMilliPerHour, periodStart: state.accruedAt, periodEnd: now, txId: res.txId },
  });
  const newTotal = state.totalClaimed + amount;
  await tx.farmState.update({
    where: { userId },
    data: { accruedAt: now, carryMilli: acc.remainderMilli, lastClaimAt: now, totalClaimed: { increment: amount }, claimCount: { increment: 1 } },
  });
  const account = await tx.account.findUniqueOrThrow({ where: { userId_kind: { userId, kind: "MAIN" } } });
  await enqueueNotification(tx, { userId, kind: "FARM", payload: { points: amount.toString(), balance: account.balance.toString() }, dedupeKey: `farm-claim:${claim.id}` });
  await creditReferralQualification(tx, userId);
  await writeAudit(tx, { actorType: "USER", actorId: userId, action: "farm.claim", entityType: "FarmClaim", entityId: claim.id, after: { amount: amount.toString(), capped: acc.capped, periodStart: state.accruedAt.toISOString(), periodEnd: now.toISOString() } });
  return { id: claim.id, amount, balance: account.balance, totalClaimed: newTotal, ratePointsPerHour: Number(state.rateMilliPerHour) / 1000, createdAt: claim.createdAt, idempotent: false };
}

export async function farmHistory(userId: string, limit = 20) {
  return prisma.farmClaim.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, take: Math.min(50, limit) });
}

export async function adminSetFarmRate(actor: { id: string; label: string; ip?: string }, userId: string, ratePointsPerHour: number | null) {
  if (ratePointsPerHour !== null && (!Number.isFinite(ratePointsPerHour) || ratePointsPerHour < 0 || ratePointsPerHour > 1000)) throw badRequest("Rate must be between 0 and 1000 points per hour.");
  await ensureFarmState(userId);
  const cfg = await getConfig();
  const before = await prisma.farmState.findUniqueOrThrow({ where: { userId } });
  const milli = BigInt(Math.round((ratePointsPerHour ?? cfg.farm.ratePointsPerHour) * 1000));
  await prisma.farmState.update({ where: { userId }, data: { rateMilliPerHour: milli } });
  await writeAudit(prisma, { actorType: "ADMIN", actorId: actor.id, actorLabel: actor.label, actorAdminId: actor.id, action: "farm.rate.updated", entityType: "User", entityId: userId, before: { rateMilliPerHour: before.rateMilliPerHour.toString() }, after: { rateMilliPerHour: milli.toString() }, ip: actor.ip });
}

export async function adminPauseFarm(actor: { id: string; label: string; ip?: string }, userId: string, paused: boolean, reason: string) {
  if (paused && reason.trim().length < 3) throw badRequest("Add a short reason.");
  await ensureFarmState(userId);
  await prisma.$transaction(async (tx) => {
    await tx.farmState.update({ where: { userId }, data: { paused, pausedReason: paused ? reason.trim().slice(0, 280) : null } });
    await enqueueNotification(tx, { userId, kind: "SECURITY", payload: { body: paused ? `Farming on your account is paused: ${reason.trim()}` : "Farming on your account is active again." } });
    await writeAudit(tx, { actorType: "ADMIN", actorId: actor.id, actorLabel: actor.label, actorAdminId: actor.id, action: paused ? "farm.paused" : "farm.resumed", entityType: "User", entityId: userId, after: { reason: reason.trim() }, ip: actor.ip });
  });
}


export interface FarmProfitClaimResult {
  id: string;
  amount: string;
  principalSnapshot: string;
  dailyRate: string;
  balance: { depositedBalance: string; profitBalance: string; reservedProfitBalance: string; availableProfitBalance: string };
  periodStart: Date;
  periodEnd: Date;
  idempotent: boolean;
}

export async function claimFarmProfit(userId: string, idempotencyKey: string): Promise<FarmProfitClaimResult> {
  if (!KEY_RE.test(idempotencyKey)) throw badRequest("Invalid claim key.", "bad_idempotency_key");
  await ensureFarmState(userId);
  const cfg = await getConfig();
  return prisma.$transaction(async (tx) => {
    const existing = await tx.farmProfitClaim.findUnique({ where: { idempotencyKey: `farm-profit:${userId}:${idempotencyKey}` } });
    if (existing) {
      const b = await tx.usdtBalance.findUnique({ where: { userId } });
      return profitClaimResult(existing, b, true);
    }
    const locked = await tx.$queryRaw<{ userId: string; profitAccruedAt: Date; paused: boolean; pausedReason: string | null }[]>(Prisma.sql`SELECT "userId", "profitAccruedAt", paused, "pausedReason" FROM "FarmState" WHERE "userId" = ${userId} FOR UPDATE`);
    if (!locked[0]) throw new AppError(404, "not_found", "Farm not found.");
    const user = await tx.user.findUnique({ where: { id: userId }, select: { status: true } });
    if (!user) throw new AppError(404, "not_found", "User not found.");
    if (user.status !== "ACTIVE") throw new AppError(403, "account_locked", "Your account cannot claim USDT profit right now.");
    if (!cfg.farm.enabled || !cfg.features.farm) throw conflict("Farming is paused right now.", "farm_disabled");
    if (locked[0].paused) throw conflict(locked[0].pausedReason ? `Farming is paused on your account: ${locked[0].pausedReason}` : "Farming is paused on your account.", "farm_paused");
    if (cfg.farm.requiresCompulsoryTasks) {
      const compulsory = await getCompulsoryStatus(userId);
      if (!compulsory.allDone) throw conflict("Complete the required tasks to unlock farming.", "compulsory_tasks_required");
    }
    const now = new Date();
    const balance = await tx.usdtBalance.upsert({ where: { userId }, create: { userId }, update: {} });
    const principal = balance.depositedBalance;
    const profitBalance = balance.profitBalance;
    const quantAccounts = await tx.account.findMany({ where: { userId, kind: { in: ["MAIN", "FROZEN"] } }, select: { balance: true } });
    const quantMilli = quantAccounts.reduce((sum, account) => sum + account.balance, 0n);
    const totalBalance = principal.plus(profitBalance).plus(new Prisma.Decimal(quantMilli.toString()).div(1000));
    const elapsedMs = Math.max(0, now.getTime() - locked[0].profitAccruedAt.getTime());
    const farmDailyRate = new Prisma.Decimal(cfg.farm.usdtDailyProfitRate);
    const profit = totalBalance.mul(farmDailyRate).mul(new Prisma.Decimal(elapsedMs)).div(MS_PER_DAY);
    if (profit.lte(0)) throw conflict("No USDT profit has accrued yet.", "nothing_to_claim");
    const claim = await tx.farmProfitClaim.create({ data: {
      userId, idempotencyKey: `farm-profit:${userId}:${idempotencyKey}`, dailyRate: farmDailyRate,
      principalSnapshot: totalBalance, profitAmount: profit, periodStart: locked[0].profitAccruedAt, periodEnd: now,
    } });
    const updated = await tx.usdtBalance.update({ where: { userId }, data: { profitBalance: { increment: profit } } });
    await tx.farmState.update({ where: { userId }, data: { profitAccruedAt: now } });
    await writeAudit(tx, { actorType: "USER", actorId: userId, action: "farm.usdt_profit.claimed", entityType: "FarmProfitClaim", entityId: claim.id, after: { amount: profit.toFixed(18), totalBalanceSnapshot: totalBalance.toFixed(18), dailyRate: farmDailyRate.toFixed(8), periodStart: locked[0].profitAccruedAt.toISOString(), periodEnd: now.toISOString() } });
    return profitClaimResult(claim, updated, false);
  });
}

function profitClaimResult(claim: { id: string; profitAmount: Prisma.Decimal; principalSnapshot: Prisma.Decimal; dailyRate: Prisma.Decimal; periodStart: Date; periodEnd: Date }, balance: { depositedBalance: Prisma.Decimal; profitBalance: Prisma.Decimal; reservedProfitBalance: Prisma.Decimal } | null, idempotent: boolean): FarmProfitClaimResult {
  const b = balance ?? { depositedBalance: new Prisma.Decimal(0), profitBalance: new Prisma.Decimal(0), reservedProfitBalance: new Prisma.Decimal(0) };
  return { id: claim.id, amount: claim.profitAmount.toFixed(18), principalSnapshot: claim.principalSnapshot.toFixed(18), dailyRate: claim.dailyRate.toFixed(6), balance: { depositedBalance: b.depositedBalance.toFixed(18), profitBalance: b.profitBalance.toFixed(18), reservedProfitBalance: b.reservedProfitBalance.toFixed(18), availableProfitBalance: b.profitBalance.minus(b.reservedProfitBalance).toFixed(18) }, periodStart: claim.periodStart, periodEnd: claim.periodEnd, idempotent };
}
