import { Prisma, prisma, type Db } from "./db";
import { AppError, badRequest } from "./errors";
import { writeAudit } from "./audit";
import { enqueueNotification } from "./outbox";
import { getConfig } from "./settings";
import { requireRealMoneyEnabled } from "./readiness";

const MAX_AMOUNT = new Prisma.Decimal("1000000000000");
const NETWORK_RE = /^[A-Za-z0-9._-]{2,32}$/;
const DESTINATION_RE = /^0x[a-fA-F0-9]{40}$/;
function amount(value: string | number | Prisma.Decimal): Prisma.Decimal {
  const raw = String(value).trim();
  if (!/^(?:0|[1-9]\d*)(?:\.\d{1,18})?$/.test(raw)) throw badRequest("Amount must be a positive USDT decimal.", "invalid_amount");
  const n = new Prisma.Decimal(raw);
  if (n.lte(0) || n.gt(MAX_AMOUNT)) throw badRequest("Amount is outside the allowed range.", "invalid_amount");
  return n;
}
function network(value: string): string { const n = value.trim().toUpperCase(); if (!NETWORK_RE.test(n)) throw badRequest("Invalid network.", "invalid_network"); return n; }
function key(value: string): string { const k = value.trim(); if (!/^[A-Za-z0-9:_.-]{8,160}$/.test(k)) throw badRequest("Invalid idempotency key.", "bad_idempotency_key"); return k; }
function publicWithdrawal(w: any) { return { ...w, amount: w.amount.toString(), feeAmount: w.feeAmount?.toString?.() ?? "0", debitAmount: w.debitAmount?.toString?.() ?? w.amount.toString() }; }

export async function recordConfirmedUsdtDeposit(args: { userId: string; network: string; txHash: string; amount: string | number; confirmations?: number; confirmedAt?: Date }) {
  requireRealMoneyEnabled();
  const n = network(args.network), a = amount(args.amount), tx = args.txHash.trim();
  if (!tx || tx.length > 256) throw badRequest("Invalid transaction hash.", "invalid_tx_hash");
  const cfg = await getConfig();
  const policy = cfg.usdt.deposits;
  if (!policy.enabled) throw new AppError(422, "deposits_disabled", "USDT deposits are temporarily disabled.");
  if ((args.confirmations ?? 0) < policy.requiredConfirmations) throw new AppError(422, "insufficient_confirmations", "Deposit is awaiting network confirmations.");
  return prisma.$transaction(async (db) => {
    const existing = await db.usdtDeposit.findUnique({ where: { network_txHash: { network: n, txHash: tx } } });
    if (existing) { if (existing.userId !== args.userId || existing.amount.toString() !== a.toString()) throw new AppError(409, "deposit_conflict", "Deposit already belongs to another account or amount."); return { deposit: existing, created: false }; }
    const below = a.lt(new Prisma.Decimal(policy.minimumUsdt));
    const over = a.gt(new Prisma.Decimal(policy.maximumUsdt));
    const manual = policy.processingPolicy === "manual_review";
    const status = below ? "BELOW_MINIMUM" as const : (over || manual) ? "OVER_MAXIMUM_REVIEW" as const : "CONFIRMED" as const;
    const reviewRequired = below || over || manual;
    const deposit = await db.usdtDeposit.create({ data: { userId: args.userId, network: n, txHash: tx, amount: a, confirmedAt: args.confirmedAt ?? new Date(), status, reviewRequired, reviewReason: below ? "below_minimum" : over ? "over_maximum" : manual ? "manual_processing_policy" : null, creditedAt: status === "CONFIRMED" ? new Date() : null } });
    if (status === "CONFIRMED") await db.usdtBalance.upsert({ where: { userId: args.userId }, create: { userId: args.userId, depositedBalance: a }, update: { depositedBalance: { increment: a } } });
    await writeAudit(db, { actorType: "SYSTEM", action: `usdt.deposit.${status.toLowerCase()}`, entityType: "UsdtDeposit", entityId: deposit.id, after: { userId: args.userId, network: n, txHash: tx, amount: a.toString(), status, reviewRequired } });
    return { deposit, created: true };
  });
}

export async function creditUsdtProfit(args: { userId: string; amount: string | number; idempotencyKey: string; memo?: string; actorId?: string }) {
  requireRealMoneyEnabled();
  const a = amount(args.amount), k = key(args.idempotencyKey);
  return prisma.$transaction(async (db) => {
    const existing = await db.usdtProfitCredit.findUnique({ where: { idempotencyKey: k } });
    if (existing) {
      if (existing.userId !== args.userId || existing.amount.toString() !== a.toString()) {
        throw new AppError(409, "profit_credit_conflict", "Idempotency key already used for another credit.");
      }
      return { credit: existing, created: false };
    }
    const credit = await db.usdtProfitCredit.create({ data: { userId: args.userId, amount: a, idempotencyKey: k, memo: args.memo?.slice(0, 300), actorId: args.actorId } });
    await db.usdtBalance.upsert({ where: { userId: args.userId }, create: { userId: args.userId, profitBalance: a }, update: { profitBalance: { increment: a } } });
    await writeAudit(db, { actorType: args.actorId ? "ADMIN" : "SYSTEM", actorId: args.actorId, action: "usdt.profit.credited", entityType: "UsdtProfitCredit", entityId: credit.id, after: { userId: args.userId, amount: a.toString(), idempotencyKey: k } });
    return { credit, created: true };
  });
}

async function lockBalance(db: Db, userId: string) {
  await db.usdtBalance.upsert({ where: { userId }, create: { userId }, update: {} });
  const rows = await db.$queryRaw<{ userId: string; depositedBalance: Prisma.Decimal; profitBalance: Prisma.Decimal; reservedProfitBalance: Prisma.Decimal }[]>(Prisma.sql`SELECT "userId", "depositedBalance", "profitBalance", "reservedProfitBalance" FROM "UsdtBalance" WHERE "userId" = ${userId} FOR UPDATE`);
  if (!rows[0]) throw new AppError(500, "usdt_balance_missing", "USDT balance is unavailable.");
  return rows[0];
}

function utcDayBounds(now = new Date()): { start: Date; end: Date; dayKey: string } {
  const y = now.getUTCFullYear(), m = now.getUTCMonth(), d = now.getUTCDate();
  return { start: new Date(Date.UTC(y, m, d)), end: new Date(Date.UTC(y, m, d + 1)), dayKey: `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}` };
}

export async function createUsdtWithdrawal(args: { userId: string; amount: string | number; destination: string; network: string; idempotencyKey: string }) {
  requireRealMoneyEnabled();
  const a = amount(args.amount), n = network(args.network), d = args.destination.trim(), k = key(args.idempotencyKey);
  if (n !== "BEP20") throw badRequest("Withdrawals are available on BEP20 only.", "invalid_network");
  if (!DESTINATION_RE.test(d)) throw badRequest("Enter a valid BEP20 destination address.", "invalid_destination");
  const cfg = await getConfig(), policy = cfg.usdt.withdrawals;
  if (!policy.enabled) throw new AppError(422, "withdrawals_disabled", "USDT withdrawals are temporarily disabled.");
  const min = new Prisma.Decimal(policy.minimumUsdt), max = new Prisma.Decimal(policy.maximumUsdt);
  if (a.lt(min)) throw new AppError(422, "withdrawal_below_minimum", `Minimum withdrawal is ${min.toString()} USDT.`);
  if (a.gt(max)) throw new AppError(422, "withdrawal_above_maximum", `Maximum withdrawal is ${max.toString()} USDT.`);
  const fee = policy.feeMode === "percentage" ? a.mul(new Prisma.Decimal(policy.feePercentage)).div(100) : new Prisma.Decimal(policy.feeAmountUsdt);
  const debit = a.plus(fee);
  return prisma.$transaction(async (db) => {
    const existing = await db.usdtWithdrawalRequest.findUnique({ where: { idempotencyKey: k } });
    if (existing) { if (existing.userId !== args.userId || existing.amount.toString() !== a.toString()) throw new AppError(409, "withdrawal_conflict", "Idempotency key already used."); return { withdrawal: existing, created: false }; }
    const now = new Date(), { start, end, dayKey } = utcDayBounds(now);
    if (policy.cooldownMinutes > 0) {
      const recent = await db.usdtWithdrawalRequest.findFirst({ where: { userId: args.userId, requestedAt: { gt: new Date(now.getTime() - policy.cooldownMinutes * 60_000) }, status: { not: "REJECTED" } }, orderBy: { requestedAt: "desc" } });
      if (recent) throw new AppError(429, "withdrawal_cooldown", `Please wait ${policy.cooldownMinutes} minutes between withdrawals.`);
    }
    const daily = await db.usdtWithdrawalRequest.aggregate({ where: { userId: args.userId, requestedAt: { gte: start, lt: end }, status: { not: "REJECTED" } }, _count: { _all: true }, _sum: { amount: true } });
    if (policy.maxPerUserPerUtcDay > 0 && daily._count._all >= policy.maxPerUserPerUtcDay) throw new AppError(422, "withdrawal_daily_count_limit", "Daily withdrawal count limit reached (UTC day).");
    if (policy.maxDailyAmountUsdt !== "0" && new Prisma.Decimal(daily._sum.amount ?? 0).plus(a).gt(new Prisma.Decimal(policy.maxDailyAmountUsdt))) throw new AppError(422, "withdrawal_daily_amount_limit", "Daily withdrawal amount limit reached (UTC day).");
    const b = await lockBalance(db, args.userId);
    if (b.depositedBalance.plus(b.profitBalance).minus(b.reservedProfitBalance).lt(debit)) throw new AppError(422, "insufficient_usdt_balance", `Not enough available USDT balance for ${debit.toString()} USDT including fee.`);
    const withdrawal = await db.usdtWithdrawalRequest.create({ data: { userId: args.userId, amount: a, feeAmount: fee, debitAmount: debit, destination: d, network: n, idempotencyKey: k } });
    await db.usdtBalance.update({ where: { userId: args.userId }, data: { reservedProfitBalance: { increment: debit } } });
    await writeAudit(db, { actorType: "USER", actorId: args.userId, action: "usdt.withdrawal.requested", entityType: "UsdtWithdrawalRequest", entityId: withdrawal.id, after: { amount: a.toString(), feeAmount: fee.toString(), debitAmount: debit.toString(), network: n, destination: d, utcDay: dayKey } });
    return { withdrawal, created: true };
  });
}

export async function getUsdtWithdrawalPolicy(userId?: string) {
  const policy = (await getConfig()).usdt.withdrawals;
  const now = new Date(), { start, end } = utcDayBounds(now);
  const where = userId ? { userId, requestedAt: { gte: start, lt: end }, status: { not: "REJECTED" as const } } : undefined;
  const daily = where ? await prisma.usdtWithdrawalRequest.aggregate({ where, _count: { _all: true }, _sum: { amount: true } }) : null;
  const usedAmount = new Prisma.Decimal(daily?._sum.amount ?? 0);
  return { ...policy, dailyUsedCount: daily?._count._all ?? 0, dailyUsedAmount: usedAmount.toString(), remainingDailyCount: policy.maxPerUserPerUtcDay > 0 ? Math.max(0, policy.maxPerUserPerUtcDay - (daily?._count._all ?? 0)) : null, remainingDailyAmount: policy.maxDailyAmountUsdt !== "0" ? Prisma.Decimal.max(0, new Prisma.Decimal(policy.maxDailyAmountUsdt).minus(usedAmount)).toString() : null };
}

export async function listUsdtWithdrawals(opts: { status?: "PENDING" | "APPROVED" | "SENT" | "REJECTED"; userId?: string } = {}) {
  return (await prisma.usdtWithdrawalRequest.findMany({ where: { ...(opts.status ? { status: opts.status } : {}), ...(opts.userId ? { userId: opts.userId } : {}) }, orderBy: { createdAt: "desc" }, take: 200, select: { id: true, userId: true, amount: true, feeAmount: true, debitAmount: true, destination: true, network: true, status: true, txHash: true, requestedAt: true, createdAt: true, user: { select: { username: true, firstName: true, lastName: true } } } })).map((w) => ({ ...publicWithdrawal(w), username: w.user.username, displayName: [w.user.firstName, w.user.lastName].filter(Boolean).join(" ") || w.user.username || null, requestedAt: w.requestedAt.toISOString() }));
}

export async function adminUsdtWithdrawalAction(args: { adminId: string; actorLabel: string; withdrawalId: string; action: "approve" | "reject" | "sent"; idempotencyKey: string; reason?: string; txHash?: string; ip?: string }) {
  requireRealMoneyEnabled();
  const k = key(args.idempotencyKey);
  const txHash = args.txHash?.trim();
  if (args.action === "sent" && txHash && txHash.length < 8) throw badRequest("If provided, the transaction ID must be at least 8 characters.", "invalid_tx_hash");
  return prisma.$transaction(async (db) => {
    const prior = await db.usdtWithdrawalAction.findUnique({ where: { idempotencyKey: k }, include: { withdrawal: true } });
    if (prior) return { withdrawal: publicWithdrawal(prior.withdrawal), created: false };
    const w = await db.usdtWithdrawalRequest.findUnique({ where: { id: args.withdrawalId } });
    if (!w) throw new AppError(404, "not_found", "Withdrawal request not found.");
    const allowed = args.action === "approve" ? w.status === "PENDING" : args.action === "reject" ? (w.status === "PENDING" || w.status === "APPROVED") : w.status === "APPROVED";
    if (!allowed) throw new AppError(409, "invalid_withdrawal_state", `Cannot ${args.action} a ${w.status.toLowerCase()} withdrawal.`);
    const b = await lockBalance(db, w.userId);
    const next = args.action === "approve" ? { status: "APPROVED" as const, approvedAt: new Date(), approvedById: args.adminId } : args.action === "reject" ? { status: "REJECTED" as const, rejectedAt: new Date(), rejectedById: args.adminId, rejectionReason: args.reason?.slice(0, 500) ?? "Rejected by administrator" } : { status: "SENT" as const, sentAt: new Date(), sentById: args.adminId, txHash: txHash || null };
    const updated = await db.usdtWithdrawalRequest.update({ where: { id: w.id }, data: next });
    if (args.action === "reject") await db.usdtBalance.update({ where: { userId: w.userId }, data: { reservedProfitBalance: { decrement: w.debitAmount } } });
    if (args.action === "sent") {
      if (b.reservedProfitBalance.lt(w.debitAmount) || b.depositedBalance.plus(b.profitBalance).lt(w.debitAmount)) throw new AppError(409, "usdt_balance_mismatch", "Reserved USDT balance is inconsistent.");
      const fromDeposited = Prisma.Decimal.min(b.depositedBalance, w.debitAmount);
      const fromProfit = w.debitAmount.minus(fromDeposited);
      await db.usdtBalance.update({ where: { userId: w.userId }, data: { reservedProfitBalance: { decrement: w.debitAmount }, depositedBalance: { decrement: fromDeposited }, profitBalance: { decrement: fromProfit } } });
    }
    await db.usdtWithdrawalAction.create({ data: { withdrawalId: w.id, action: args.action, idempotencyKey: k, adminId: args.adminId, reason: args.reason?.slice(0, 500), txHash: txHash || null } });
    if (args.action === "approve" || args.action === "reject") {
      const approved = args.action === "approve";
      await enqueueNotification(db, {
        userId: w.userId,
        kind: "SECURITY",
        dedupeKey: `withdrawal-status:${k}`,
        payload: {
          title: approved ? "Withdrawal approved" : "Withdrawal declined",
          body: approved
            ? `Your USDT withdrawal request for ${w.amount.toString()} USDT was approved by an administrator and is ready for manual processing.`
            : `Your USDT withdrawal request for ${w.amount.toString()} USDT was declined by an administrator.${args.reason ? ` Reason: ${args.reason.slice(0, 500)}` : ""}`,
          tab: "account",
        },
      });
    }
    await writeAudit(db, { actorType: "ADMIN", actorId: args.adminId, actorLabel: args.actorLabel, actorAdminId: args.adminId, action: `usdt.withdrawal.${args.action}`, entityType: "UsdtWithdrawalRequest", entityId: w.id, before: { status: w.status, amount: w.amount.toString() }, after: { status: updated.status, txHash: updated.txHash, feeAmount: updated.feeAmount.toString(), debitAmount: updated.debitAmount.toString() }, ip: args.ip });
    return { withdrawal: publicWithdrawal(updated), created: true };
  });
}

export async function getUsdtBalance(userId: string) { const b = await prisma.usdtBalance.findUnique({ where: { userId } }); return b ? { depositedBalance: b.depositedBalance.toString(), profitBalance: b.profitBalance.toString(), reservedProfitBalance: b.reservedProfitBalance.toString(), availableProfitBalance: b.profitBalance.minus(b.reservedProfitBalance).toString(), availableWithdrawableBalance: b.depositedBalance.plus(b.profitBalance).minus(b.reservedProfitBalance).toString() } : { depositedBalance: "0", profitBalance: "0", reservedProfitBalance: "0", availableProfitBalance: "0", availableWithdrawableBalance: "0" }; }
