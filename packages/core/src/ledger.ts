import { randomUUID } from "node:crypto";
import { Prisma, type Db } from "./db";
import { badRequest, AppError } from "./errors";

/**
 * Double-entry, append-only ledger for virtual QUANT points.
 *
 * Invariants enforced here (and by database constraints/triggers):
 *  - Every transaction has postings that sum to exactly zero.
 *  - User accounts (MAIN, FROZEN) can never go negative.
 *  - MINT is a system account that mirrors issued points (negative balance).
 *  - A transaction is identified by a unique idempotency key, so retries never
 *    double-credit.
 *  - Rows are never updated or deleted (DB trigger).
 */

export const MINT_SYSTEM_KEY = "mint";
export const MAX_POSTING = 1_000_000_000n; // 1e9 points per posting, sanity ceiling
export const MAX_TX_TOTAL = 10_000_000_000n;

export type LedgerKindName =
  | "WELCOME_GIFT"
  | "DAILY_GIFT"
  | "PROMO_GIFT"
  | "CAMPAIGN_GIFT"
  | "FARM_CLAIM"
  | "TASK_REWARD"
  | "REFERRAL_REWARD"
  | "ADMIN_CREDIT"
  | "ADMIN_DEBIT"
  | "ADMIN_FREEZE"
  | "ADMIN_UNFREEZE";

export type AccountRef = { userId: string; kind: "MAIN" | "FROZEN" } | { system: "MINT" };

export interface PostingInput {
  account: AccountRef;
  /** Positive = credit to account, negative = debit from account. */
  delta: bigint;
}

export interface PostLedgerInput {
  kind: LedgerKindName;
  idempotencyKey: string;
  memo?: string;
  actorId?: string | null;
  refType?: string | null;
  refId?: string | null;
  postings: PostingInput[];
}

export interface LedgerResult {
  txId: string;
  created: boolean;
}

const KEY_RE = /^[A-Za-z0-9:_.\-]{6,140}$/;

function refKey(ref: AccountRef): string {
  return "system" in ref ? `system:${ref.system}` : `user:${ref.userId}:${ref.kind}`;
}

function validate(input: PostLedgerInput): void {
  if (!KEY_RE.test(input.idempotencyKey)) {
    throw badRequest("Invalid idempotency key", "bad_idempotency_key");
  }
  if (!input.postings.length) throw badRequest("Ledger transaction has no postings");
  if (input.postings.length > 100) throw badRequest("Too many postings");
  let sum = 0n;
  let total = 0n;
  for (const p of input.postings) {
    if (typeof p.delta !== "bigint") throw badRequest("Posting delta must be an integer");
    if (p.delta === 0n) throw badRequest("Posting delta must not be zero");
    const abs = p.delta < 0n ? -p.delta : p.delta;
    if (abs > MAX_POSTING) throw badRequest("Posting amount exceeds the allowed ceiling");
    sum += p.delta;
    total += abs;
    if ("userId" in p.account && !p.account.userId) throw badRequest("Missing user account reference");
  }
  if (sum !== 0n) throw new AppError(500, "ledger_unbalanced", "Internal ledger error: transaction does not balance");
  if (total > MAX_TX_TOTAL * 2n) throw badRequest("Transaction total exceeds the allowed ceiling");
}

/** Merge postings per account, then insert-if-missing accounts and lock them. */
async function lockAccounts(db: Db, refs: AccountRef[]): Promise<Map<string, { id: string; kind: string; balance: bigint }>> {
  const now = new Date();
  for (const ref of refs) {
    if ("system" in ref) {
      await db.$executeRaw(
        Prisma.sql`INSERT INTO "Account" (id, kind, "systemKey", balance, "createdAt", "updatedAt")
          VALUES (${randomUUID()}, 'MINT'::"AccountKind", ${MINT_SYSTEM_KEY}, 0, ${now}, ${now})
          ON CONFLICT ("systemKey") DO NOTHING`
      );
    } else {
      await db.$executeRaw(
        Prisma.sql`INSERT INTO "Account" (id, "userId", kind, balance, "createdAt", "updatedAt")
          VALUES (${randomUUID()}, ${ref.userId}, ${ref.kind}::"AccountKind", 0, ${now}, ${now})
          ON CONFLICT ("userId", kind) DO NOTHING`
      );
    }
  }
  const out = new Map<string, { id: string; kind: string; balance: bigint }>();
  for (const ref of refs) {
    const row =
      "system" in ref
        ? await db.account.findUnique({ where: { systemKey: MINT_SYSTEM_KEY }, select: { id: true, kind: true, balance: true } })
        : await db.account.findUnique({
            where: { userId_kind: { userId: ref.userId, kind: ref.kind } },
            select: { id: true, kind: true, balance: true },
          });
    if (!row) throw new AppError(500, "account_missing", "Internal ledger error: account could not be created");
    out.set(refKey(ref), row);
  }
  const ids = Array.from(new Set(Array.from(out.values()).map((r) => r.id))).sort();
  const locked = await db.$queryRaw<{ id: string; kind: string; balance: bigint }[]>(
    Prisma.sql`SELECT id, kind::text AS kind, balance FROM "Account" WHERE id IN (${Prisma.join(ids)}) ORDER BY id FOR UPDATE`
  );
  const byId = new Map(locked.map((r) => [r.id, r]));
  for (const [key, row] of out) {
    const fresh = byId.get(row.id);
    if (!fresh) throw new AppError(500, "account_missing", "Internal ledger error: account disappeared");
    out.set(key, fresh);
  }
  return out;
}

/**
 * Post a balanced transaction. Must be called inside a database transaction.
 * If a transaction with the same idempotency key already exists, returns it
 * with `created: false` (safe to call again).
 */
export async function postLedger(db: Db, input: PostLedgerInput): Promise<LedgerResult> {
  validate(input);

  const existing = await db.ledgerTx.findUnique({ where: { idempotencyKey: input.idempotencyKey }, select: { id: true } });
  if (existing) return { txId: existing.id, created: false };

  // merge deltas per account
  const merged = new Map<string, { ref: AccountRef; delta: bigint }>();
  for (const p of input.postings) {
    const k = refKey(p.account);
    const cur = merged.get(k);
    if (cur) cur.delta += p.delta;
    else merged.set(k, { ref: p.account, delta: p.delta });
  }
  const entries = Array.from(merged.values()).filter((e) => e.delta !== 0n);
  if (!entries.length) throw badRequest("Ledger transaction has no effective postings");
  const totalCheck = entries.reduce((s, e) => s + e.delta, 0n);
  if (totalCheck !== 0n) throw new AppError(500, "ledger_unbalanced", "Internal ledger error: transaction does not balance");

  const accounts = await lockAccounts(db, entries.map((e) => e.ref));

  // compute resulting balances and verify they are allowed
  const updates: { id: string; balance: bigint; delta: bigint }[] = [];
  for (const e of entries) {
    const acc = accounts.get(refKey(e.ref))!;
    const next = acc.balance + e.delta;
    if (acc.kind !== "MINT" && next < 0n) {
      throw new AppError(422, "insufficient_points", "Not enough QUANT points in this balance.");
    }
    if (acc.kind === "MINT" && next > 0n) {
      throw new AppError(500, "ledger_invariant", "Internal ledger error: mint account cannot hold positive balance");
    }
    updates.push({ id: acc.id, balance: next, delta: e.delta });
  }

  const tx = await db.ledgerTx.create({
    data: {
      kind: input.kind,
      idempotencyKey: input.idempotencyKey,
      memo: input.memo?.slice(0, 300) ?? null,
      actorId: input.actorId ?? null,
      refType: input.refType ?? null,
      refId: input.refId ?? null,
    },
    select: { id: true },
  });

  updates.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  await db.ledgerPosting.createMany({
    data: updates.map((u) => ({ txId: tx.id, accountId: u.id, delta: u.delta, balanceAfter: u.balance })),
  });
  for (const u of updates) {
    await db.account.update({ where: { id: u.id }, data: { balance: u.balance } });
  }
  return { txId: tx.id, created: true };
}

/** Post a transaction and return the created row; caller supplies the transaction. */
export async function getBalances(userId: string): Promise<{ main: bigint; frozen: bigint; total: bigint }> {
  const rows = await (await import("./db")).prisma.account.findMany({ where: { userId }, select: { kind: true, balance: true } });
  let main = 0n;
  let frozen = 0n;
  for (const r of rows) {
    if (r.kind === "MAIN") main = r.balance;
    if (r.kind === "FROZEN") frozen = r.balance;
  }
  return { main, frozen, total: main + frozen };
}

const EARN_KINDS: LedgerKindName[] = [
  "WELCOME_GIFT",
  "DAILY_GIFT",
  "PROMO_GIFT",
  "CAMPAIGN_GIFT",
  "FARM_CLAIM",
  "TASK_REWARD",
  "REFERRAL_REWARD",
  "ADMIN_CREDIT",
];

export async function lifetimeEarned(userId: string): Promise<bigint> {
  const { prisma } = await import("./db");
  const agg = await prisma.ledgerPosting.aggregate({
    where: {
      account: { userId, kind: "MAIN" },
      tx: { kind: { in: EARN_KINDS } },
      delta: { gt: 0 },
    },
    _sum: { delta: true },
  });
  return agg._sum.delta ?? 0n;
}

export interface HistoryEntry {
  id: string;
  kind: string;
  delta: bigint;
  balanceAfter: bigint;
  memo: string | null;
  createdAt: Date;
}

export async function userHistory(userId: string, opts: { cursor?: string; limit?: number } = {}): Promise<{ items: HistoryEntry[]; nextCursor: string | null }> {
  const { prisma } = await import("./db");
  const limit = Math.min(50, Math.max(1, opts.limit ?? 20));
  const rows = await prisma.ledgerPosting.findMany({
    where: { account: { userId } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: limit + 1,
    ...(opts.cursor ? { cursor: { id: opts.cursor }, skip: 1 } : {}),
    include: { tx: { select: { kind: true, memo: true, createdAt: true } } },
  });
  const page = rows.slice(0, limit);
  return {
    items: page.map((r) => ({
      id: r.id,
      kind: r.tx.kind,
      delta: r.delta,
      balanceAfter: r.balanceAfter,
      memo: r.tx.memo,
      createdAt: r.tx.createdAt,
    })),
    nextCursor: rows.length > limit ? page[page.length - 1]!.id : null,
  };
}

export async function totals(): Promise<{ outstanding: bigint; issued: bigint; mintBalance: bigint }> {
  const { prisma } = await import("./db");
  const rows = await prisma.account.groupBy({ by: ["kind"], _sum: { balance: true } });
  let outstanding = 0n;
  let mint = 0n;
  for (const r of rows) {
    if (r.kind === "MAIN" || r.kind === "FROZEN") outstanding += r._sum.balance ?? 0n;
    if (r.kind === "MINT") mint = r._sum.balance ?? 0n;
  }
  return { outstanding, issued: -mint, mintBalance: mint };
}

export interface ReconcileResult {
  ok: boolean;
  mintBalance: bigint;
  userSum: bigint;
  drift: bigint;
  accountsChecked: number;
  discrepancies: { accountId: string; balance: bigint; computed: bigint }[];
}

/** Full reconciliation: mint + user balances = 0, and every balance equals its postings. */
export async function reconcileLedger(limitDiscrepancies = 20): Promise<ReconcileResult> {
  const { prisma } = await import("./db");
  const rows = await prisma.$queryRaw<{ id: string; kind: string; balance: bigint; computed: bigint | null }[]>(
    Prisma.sql`SELECT a.id, a.kind::text AS kind, a.balance, (SELECT COALESCE(SUM(p.delta),0)::bigint FROM "LedgerPosting" p WHERE p."accountId" = a.id) AS computed FROM "Account" a`
  );
  let userSum = 0n;
  let mintBalance = 0n;
  const discrepancies: ReconcileResult["discrepancies"] = [];
  for (const r of rows) {
    const computed = r.computed ?? 0n;
    if (computed !== r.balance) {
      if (discrepancies.length < limitDiscrepancies) discrepancies.push({ accountId: r.id, balance: r.balance, computed });
    }
    if (r.kind === "MINT") mintBalance = r.balance;
    else userSum += r.balance;
  }
  const drift = mintBalance + userSum;
  return { ok: discrepancies.length === 0 && drift === 0n, mintBalance, userSum, drift, accountsChecked: rows.length, discrepancies };
}

/** Serialize an admin ledger action (freeze/unfreeze/credit/debit) with audit + idempotency. */
export async function adminLedgerAction(args: {
  adminId: string;
  actorLabel: string;
  userId: string;
  action: "credit" | "debit" | "freeze" | "unfreeze";
  amount: bigint;
  reason: string;
  ip?: string;
}): Promise<LedgerResult> {
  const { prisma } = await import("./db");
  const { writeAudit } = await import("./audit");
  const amount = args.amount;
  if (amount <= 0n) throw badRequest("Amount must be a positive whole number of points");
  if (amount > MAX_POSTING) throw badRequest("Amount is too large");
  const idempotencyKey = `admin:${args.action}:${args.userId}:${randomUUID()}`;
  const kind: LedgerKindName =
    args.action === "credit" ? "ADMIN_CREDIT" : args.action === "debit" ? "ADMIN_DEBIT" : args.action === "freeze" ? "ADMIN_FREEZE" : "ADMIN_UNFREEZE";
  return prisma.$transaction(async (tx) => {
    const user = await tx.user.findUnique({ where: { id: args.userId }, select: { id: true } });
    if (!user) throw new AppError(404, "not_found", "User not found.");
    const before = await tx.account.findMany({ where: { userId: args.userId }, select: { kind: true, balance: true } });
    const postings: PostingInput[] =
      args.action === "credit"
        ? [{ account: { system: "MINT" }, delta: -amount }, { account: { userId: args.userId, kind: "MAIN" }, delta: amount }]
        : args.action === "debit"
          ? [{ account: { userId: args.userId, kind: "MAIN" }, delta: -amount }, { account: { system: "MINT" }, delta: amount }]
          : args.action === "freeze"
            ? [{ account: { userId: args.userId, kind: "MAIN" }, delta: -amount }, { account: { userId: args.userId, kind: "FROZEN" }, delta: amount }]
            : [{ account: { userId: args.userId, kind: "FROZEN" }, delta: -amount }, { account: { userId: args.userId, kind: "MAIN" }, delta: amount }];
    const res = await postLedger(tx, {
      kind,
      idempotencyKey,
      memo: args.reason.slice(0, 280),
      actorId: args.adminId,
      refType: "admin_action",
      refId: args.adminId,
      postings,
    });
    await writeAudit(tx, {
      actorType: "ADMIN",
      actorId: args.adminId,
      actorLabel: args.actorLabel,
      actorAdminId: args.adminId,
      action: `points.${args.action}`,
      entityType: "User",
      entityId: args.userId,
      before: { accounts: before.map((b) => ({ kind: b.kind, balance: b.balance.toString() })) },
      after: { amount: amount.toString(), reason: args.reason },
      ip: args.ip,
    });
    return res;
  });
}
