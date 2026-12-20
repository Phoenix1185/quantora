import { z } from "zod";
import { prisma, Prisma, type Tx } from "./db";
import { AppError, badRequest, conflict, notFound, validationError } from "./errors";
import { getConfig } from "./settings";
import { postLedger } from "./ledger";
import { enqueueNotification } from "./outbox";
import { writeAudit } from "./audit";
import { startOfUtcDay, safeHttpUrl, truncate, parseQuant } from "./utils";
import { creditReferralQualification } from "./referrals";
import { requireActiveUser } from "./users";
import { createTelegramApi, isMemberStatus, TelegramApiError, type TelegramApi } from "./telegram/api";

export const VISIT_MIN_SECONDS = 15;

export const taskCreateSchema = z
  .object({
    title: z.string().trim().min(3).max(120),
    description: z.string().trim().min(3).max(2000),
    instructions: z.string().trim().max(4000).nullish(),
    category: z.enum(["TELEGRAM", "SOCIAL", "WEBSITE", "APP", "CUSTOM"]),
    verification: z.enum(["AUTO_CHANNEL", "VISIT_LINK", "PROOF", "MANUAL"]),
    destinationUrl: z.string().trim().max(512).nullish(),
    chatId: z.string().trim().max(64).nullish(),
    chatLabel: z.string().trim().max(64).nullish(),
    reward: z.number().min(0.001).max(10000),
    totalSlots: z.number().int().min(1).max(1_000_000).nullish(),
    budget: z.number().min(0.001).max(1_000_000_000).nullish(),
    perUserLimit: z.number().int().min(1).max(10).default(1),
    startsAt: z.string().datetime({ offset: true }).nullish(),
    endsAt: z.string().datetime({ offset: true }).nullish(),
    isCompulsory: z.boolean().default(false),
    isActive: z.boolean().default(true),
    sortOrder: z.number().int().min(0).max(10000).default(0),
  })
  .superRefine((v, ctx) => {
    if (v.verification === "AUTO_CHANNEL") {
      if (!v.chatId || !/^(-?\d{4,20}|@[A-Za-z0-9_]{4,32})$/.test(v.chatId)) {
        ctx.addIssue({ code: "custom", message: "AUTO_CHANNEL tasks need a Telegram chat (@channel or numeric id).", path: ["chatId"] });
      }
    }
    if (v.verification === "VISIT_LINK" && !safeHttpUrl(v.destinationUrl)) {
      ctx.addIssue({ code: "custom", message: "VISIT_LINK tasks need a valid http(s) destination URL.", path: ["destinationUrl"] });
    }
    if (v.destinationUrl && !safeHttpUrl(v.destinationUrl) && v.verification !== "AUTO_CHANNEL") {
      ctx.addIssue({ code: "custom", message: "Destination URL must start with http:// or https://", path: ["destinationUrl"] });
    }
    if (v.startsAt && v.endsAt && new Date(v.endsAt) <= new Date(v.startsAt)) {
      ctx.addIssue({ code: "custom", message: "End date must be after start date.", path: ["endsAt"] });
    }
  });

export type TaskCreateInput = z.input<typeof taskCreateSchema>;
export type TaskParsedInput = z.output<typeof taskCreateSchema>;

const VERIFICATION_LABEL: Record<string, string> = {
  AUTO_CHANNEL: "Verified by bot",
  VISIT_LINK: "Link visit",
  PROOF: "Proof review",
  MANUAL: "Manual review",
};

let apiSingleton: TelegramApi | null = null;
export function getTelegramApi(): TelegramApi {
  if (!apiSingleton) apiSingleton = createTelegramApi(process.env.BOT_TOKEN?.trim());
  return apiSingleton;
}
export function setTelegramApiForTests(api: TelegramApi | null): void {
  apiSingleton = api;
}

function parseTaskInput(input: TaskCreateInput): TaskParsedInput {
  const r = taskCreateSchema.safeParse(input);
  if (!r.success) {
    const first = r.error.issues[0];
    throw validationError(first?.message ?? "Invalid task data", r.error.flatten());
  }
  return r.data;
}

function taskData(p: TaskParsedInput) {
  return {
    title: p.title,
    description: p.description,
    instructions: p.instructions ?? null,
    category: p.category,
    verification: p.verification,
    destinationUrl: p.destinationUrl ?? null,
    chatId: p.chatId ?? null,
    chatLabel: p.chatLabel ?? null,
    reward: parseQuant(p.reward),
    totalSlots: p.totalSlots ?? null,
    budget: p.budget != null ? parseQuant(p.budget) : null,
    perUserLimit: p.perUserLimit,
    startsAt: p.startsAt ? new Date(p.startsAt) : null,
    endsAt: p.endsAt ? new Date(p.endsAt) : null,
    isCompulsory: p.isCompulsory,
    isActive: p.isActive,
    sortOrder: p.sortOrder,
  };
}

// ---------------------------------------------------------------------------
// Admin task management
// ---------------------------------------------------------------------------
export interface ActorCtx {
  id: string;
  label: string;
  ip?: string;
}

export async function createTask(actor: ActorCtx, input: TaskCreateInput) {
  const data = taskData(parseTaskInput(input));
  const task = await prisma.task.create({ data: { ...data, createdById: actor.id } });
  await writeAudit(prisma, { actorType: "ADMIN", actorId: actor.id, actorLabel: actor.label, actorAdminId: actor.id, action: "task.created", entityType: "Task", entityId: task.id, after: { ...data, reward: data.reward.toString() }, ip: actor.ip });
  return task;
}

export async function updateTask(actor: ActorCtx, id: string, patch: Partial<TaskCreateInput>) {
  const current = await prisma.task.findUnique({ where: { id } });
  if (!current) throw notFound("Task not found.");
  const merged = {
    title: current.title,
    description: current.description,
    instructions: current.instructions,
    category: current.category,
    verification: current.verification,
    destinationUrl: current.destinationUrl,
    chatId: current.chatId,
    chatLabel: current.chatLabel,
    reward: Number(current.reward) / 1000,
    totalSlots: current.totalSlots,
    budget: current.budget != null ? Number(current.budget) / 1000 : null,
    perUserLimit: current.perUserLimit,
    startsAt: current.startsAt ? current.startsAt.toISOString() : null,
    endsAt: current.endsAt ? current.endsAt.toISOString() : null,
    isCompulsory: current.isCompulsory,
    isActive: current.isActive,
    sortOrder: current.sortOrder,
    ...patch,
  };
  const data = taskData(parseTaskInput(merged));
  const task = await prisma.task.update({ where: { id }, data });
  await writeAudit(prisma, { actorType: "ADMIN", actorId: actor.id, actorLabel: actor.label, actorAdminId: actor.id, action: "task.updated", entityType: "Task", entityId: id, before: { ...current, reward: current.reward.toString(), budget: current.budget?.toString() ?? null }, after: { ...data, reward: data.reward.toString(), budget: data.budget?.toString() ?? null }, ip: actor.ip });
  return task;
}

export async function duplicateTask(actor: ActorCtx, id: string) {
  const src = await prisma.task.findUnique({ where: { id } });
  if (!src) throw notFound("Task not found.");
  const task = await prisma.task.create({
    data: {
      title: truncate(`${src.title} (copy)`, 120),
      description: src.description,
      instructions: src.instructions,
      category: src.category,
      verification: src.verification,
      destinationUrl: src.destinationUrl,
      chatId: src.chatId,
      chatLabel: src.chatLabel,
      reward: src.reward,
      totalSlots: src.totalSlots,
      budget: src.budget,
      perUserLimit: src.perUserLimit,
      startsAt: src.startsAt,
      endsAt: src.endsAt,
      isCompulsory: src.isCompulsory,
      isActive: false,
      sortOrder: src.sortOrder,
      createdById: actor.id,
    },
  });
  await writeAudit(prisma, { actorType: "ADMIN", actorId: actor.id, actorLabel: actor.label, actorAdminId: actor.id, action: "task.duplicated", entityType: "Task", entityId: task.id, after: { from: id }, ip: actor.ip });
  return task;
}

export async function setTaskArchived(actor: ActorCtx, id: string, archived: boolean) {
  const task = await prisma.task.update({ where: { id }, data: { isArchived: archived, isActive: archived ? false : true } });
  await writeAudit(prisma, { actorType: "ADMIN", actorId: actor.id, actorLabel: actor.label, actorAdminId: actor.id, action: archived ? "task.archived" : "task.restored", entityType: "Task", entityId: id, ip: actor.ip });
  return task;
}

export async function listAdminTasks(filters: { status?: "active" | "paused" | "archived"; q?: string; page?: number; pageSize?: number } = {}) {
  const pageSize = Math.min(100, Math.max(5, filters.pageSize ?? 20));
  const page = Math.max(1, filters.page ?? 1);
  const where: Prisma.TaskWhereInput = {};
  if (filters.status === "active") Object.assign(where, { isActive: true, isArchived: false });
  else if (filters.status === "paused") Object.assign(where, { isActive: false, isArchived: false });
  else if (filters.status === "archived") Object.assign(where, { isArchived: true });
  else Object.assign(where, { isArchived: false });
  if (filters.q) where.title = { contains: filters.q, mode: "insensitive" };
  const [items, total] = await Promise.all([
    prisma.task.findMany({ where, orderBy: [{ isCompulsory: "desc" }, { sortOrder: "asc" }, { createdAt: "desc" }], skip: (page - 1) * pageSize, take: pageSize }),
    prisma.task.count({ where }),
  ]);
  const ids = items.map((t) => t.id);
  const pending = await prisma.taskSubmission.groupBy({ by: ["taskId"], where: { taskId: { in: ids }, status: { in: ["SUBMITTED", "UNDER_REVIEW"] } }, _count: { _all: true } });
  const pend = new Map(pending.map((p) => [p.taskId, p._count._all]));
  return { items: items.map((t) => ({ ...t, pendingCount: pend.get(t.id) ?? 0 })), total, page, pageSize };
}

export async function taskAnalytics(taskId: string) {
  const task = await prisma.task.findUnique({ where: { id: taskId } });
  if (!task) throw notFound("Task not found.");
  const groups = await prisma.taskSubmission.groupBy({ by: ["status"], where: { taskId }, _count: { _all: true } });
  const counts = Object.fromEntries(groups.map((g) => [g.status, g._count._all]));
  const reviewed = (counts.APPROVED ?? 0) + (counts.REJECTED ?? 0);
  const approvedAgg = await prisma.ledgerPosting.aggregate({
    where: { tx: { kind: "TASK_REWARD", refType: "task", refId: taskId }, account: { kind: "MAIN" }, delta: { gt: 0 } },
    _sum: { delta: true },
  });
  return {
    counts,
    approvalRate: reviewed ? Math.round(((counts.APPROVED ?? 0) / reviewed) * 1000) / 10 : null,
    rewardCost: approvedAgg._sum.delta ?? 0n,
  };
}

// ---------------------------------------------------------------------------
// User-facing task list
// ---------------------------------------------------------------------------
export type SubmissionStatusName = "SUBMITTED" | "UNDER_REVIEW" | "APPROVED" | "REJECTED" | "RESUBMISSION_REQUESTED" | "EXPIRED";

export interface UserTaskView {
  id: string;
  title: string;
  description: string;
  instructions: string | null;
  category: string;
  verification: string;
  verificationLabel: string;
  destinationUrl: string | null;
  chatLabel: string | null;
  reward: bigint;
  totalSlots: number | null;
  approvedCount: number;
  slotsLeft: number | null;
  perUserLimit: number;
  attempts: number;
  approvedByUser: number;
  pending: boolean;
  lastStatus: SubmissionStatusName | null;
  canSubmit: boolean;
  lockedReason: string | null;
  isCompulsory: boolean;
  startsAt: Date | null;
  endsAt: Date | null;
  progressPct: number;
}

function taskOpen(t: { isActive: boolean; isArchived: boolean; startsAt: Date | null; endsAt: Date | null }, now = new Date()): boolean {
  return t.isActive && !t.isArchived && (!t.startsAt || t.startsAt <= now) && (!t.endsAt || t.endsAt >= now);
}

export async function listTasksForUser(userId: string): Promise<UserTaskView[]> {
  const now = new Date();
  const tasks = await prisma.task.findMany({
    where: { isArchived: false, isActive: true, OR: [{ startsAt: null }, { startsAt: { lte: now } }], AND: [{ OR: [{ endsAt: null }, { endsAt: { gte: now } }] }] },
    orderBy: [{ isCompulsory: "desc" }, { sortOrder: "asc" }, { createdAt: "desc" }],
    take: 200,
  });
  if (!tasks.length) return [];
  const subs = await prisma.taskSubmission.findMany({
    where: { userId, taskId: { in: tasks.map((t) => t.id) } },
    orderBy: { createdAt: "desc" },
    select: { taskId: true, status: true },
  });
  const byTask = new Map<string, SubmissionStatusName[]>();
  for (const s of subs) {
    const arr = byTask.get(s.taskId) ?? [];
    arr.push(s.status as SubmissionStatusName);
    byTask.set(s.taskId, arr);
  }
  return tasks.map((t) => {
    const mine = byTask.get(t.id) ?? [];
    const approved = mine.filter((s) => s === "APPROVED").length;
    const pending = mine.some((s) => s === "SUBMITTED" || s === "UNDER_REVIEW");
    const last = mine[0] ?? null;
    const slotsLeft = t.totalSlots != null ? Math.max(0, t.totalSlots - t.approvedCount) : null;
    let canSubmit = true;
    let reason: string | null = null;
    if (approved >= t.perUserLimit) { canSubmit = false; reason = "Completed"; }
    else if (pending) { canSubmit = false; reason = "Awaiting review"; }
    else if (slotsLeft === 0) { canSubmit = false; reason = "Task is full"; }
    return {
      id: t.id,
      title: t.title,
      description: t.description,
      instructions: t.instructions,
      category: t.category,
      verification: t.verification,
      verificationLabel: VERIFICATION_LABEL[t.verification] ?? t.verification,
      destinationUrl: t.destinationUrl,
      chatLabel: t.chatLabel,
      reward: t.reward,
      totalSlots: t.totalSlots,
      approvedCount: t.approvedCount,
      slotsLeft,
      perUserLimit: t.perUserLimit,
      attempts: mine.length,
      approvedByUser: approved,
      pending,
      lastStatus: last,
      canSubmit,
      lockedReason: reason,
      isCompulsory: t.isCompulsory,
      startsAt: t.startsAt,
      endsAt: t.endsAt,
      progressPct: t.totalSlots ? Math.min(100, Math.round((t.approvedCount / t.totalSlots) * 100)) : 0,
    };
  });
}

export async function listMySubmissions(userId: string, limit = 50) {
  return prisma.taskSubmission.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    take: Math.min(100, limit),
    include: { task: { select: { id: true, title: true, reward: true, category: true, verification: true, isCompulsory: true } } },
  });
}

export interface CompulsoryStatus {
  required: number;
  completed: number;
  allDone: boolean;
  missing: { id: string; title: string }[];
}

export async function getCompulsoryStatus(userId: string): Promise<CompulsoryStatus> {
  const now = new Date();
  const tasks = await prisma.task.findMany({
    where: {
      isCompulsory: true,
      isActive: true,
      isArchived: false,
      OR: [{ startsAt: null }, { startsAt: { lte: now } }],
      AND: [{ OR: [{ endsAt: null }, { endsAt: { gte: now } }] }],
    },
    select: { id: true, title: true },
    take: 50,
  });
  if (!tasks.length) return { required: 0, completed: 0, allDone: true, missing: [] };
  const approved = await prisma.taskSubmission.findMany({
    where: { userId, taskId: { in: tasks.map((t) => t.id) }, status: "APPROVED" },
    select: { taskId: true },
    distinct: ["taskId"],
  });
  const done = new Set(approved.map((a) => a.taskId));
  const missing = tasks.filter((t) => !done.has(t.id));
  return { required: tasks.length, completed: tasks.length - missing.length, allDone: missing.length === 0, missing };
}

// ---------------------------------------------------------------------------
// Submissions
// ---------------------------------------------------------------------------
export interface ProofFile {
  path: string;
  mime: string;
  size: number;
  hash: string;
}

export interface SubmitPayload {
  accountIdentifier?: string | null;
  note?: string | null;
  proof?: ProofFile | null;
}

export interface SubmissionResult {
  submission: { id: string; status: SubmissionStatusName; attempt: number };
  autoApproved: boolean;
  points: bigint;
}

const IMAGE_MIMES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);

function sanitizeIdentifier(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const s = input.trim().replace(/[\u0000-\u001f\u007f]/g, "").slice(0, 128);
  return s.length ? s : null;
}

async function lockTaskRow(tx: Tx, taskId: string) {
  const rows = await tx.$queryRaw<
    { id: string; approvedCount: number; awardedPoints: bigint; reward: bigint; budget: bigint | null; totalSlots: number | null; perUserLimit: number; isActive: boolean; isArchived: boolean; endsAt: Date | null }[]
  >(Prisma.sql`SELECT id, "approvedCount", "awardedPoints", reward, budget, "totalSlots", "perUserLimit", "isActive", "isArchived", "endsAt" FROM "Task" WHERE id = ${taskId} FOR UPDATE`);
  return rows[0] ?? null;
}

async function approveLocked(
  tx: Tx,
  actor: ActorCtx | null,
  submissionId: string,
  note: string | null
): Promise<{ status: "approved" | "already_approved"; points: bigint; userId: string; taskTitle: string }> {
  const locked = await tx.$queryRaw<{ id: string; status: string; ledgerTxId: string | null }[]>(
    Prisma.sql`SELECT id, status::text AS status, "ledgerTxId" FROM "TaskSubmission" WHERE id = ${submissionId} FOR UPDATE`
  );
  const sub = locked[0];
  if (!sub) throw notFound("Submission not found.");
  const full = await tx.taskSubmission.findUniqueOrThrow({ where: { id: submissionId }, include: { task: true } });
  if (sub.status === "APPROVED") return { status: "already_approved", points: full.task.reward, userId: full.userId, taskTitle: full.task.title };
  if (sub.status !== "SUBMITTED" && sub.status !== "UNDER_REVIEW") throw conflict("This submission can no longer be approved.", "not_reviewable");
  const task = await lockTaskRow(tx, full.taskId);
  if (!task) throw notFound("Task not found.");
  if (task.isArchived || !task.isActive) throw conflict("This task is not active.", "task_inactive");
  if (task.endsAt && task.endsAt < new Date()) throw conflict("This task has ended.", "task_ended");
  if (task.totalSlots != null && task.approvedCount >= task.totalSlots) throw conflict("This task is full.", "task_full");
  if (task.budget != null && task.awardedPoints + task.reward > task.budget) throw conflict("This task's budget is used up.", "budget_exhausted");
  const res = await postLedger(tx, {
    kind: "TASK_REWARD",
    idempotencyKey: `task:${submissionId}`,
    memo: `Task reward: ${truncate(full.task.title, 60)}`,
    refType: "task",
    refId: full.taskId,
    actorId: actor?.id ?? null,
    postings: [
      { account: { system: "MINT" }, delta: -task.reward },
      { account: { userId: full.userId, kind: "MAIN" }, delta: task.reward },
    ],
  });
  await tx.taskSubmission.update({
    where: { id: submissionId },
    data: { status: "APPROVED", reviewedAt: new Date(), reviewedById: actor?.id ?? null, reviewNote: note ?? null, ledgerTxId: res.txId },
  });
  await tx.task.update({ where: { id: full.taskId }, data: { approvedCount: { increment: 1 }, awardedPoints: { increment: task.reward } } });
  await enqueueNotification(tx, { userId: full.userId, kind: "TASK_APPROVED", payload: { points: task.reward.toString(), taskTitle: full.task.title }, dedupeKey: `task-approved:${submissionId}` });
  await writeAudit(tx, {
    actorType: actor ? "ADMIN" : "SYSTEM",
    actorId: actor?.id ?? null,
    actorLabel: actor?.label ?? "auto-verification",
    actorAdminId: actor?.id ?? null,
    action: "task.submission.approved",
    entityType: "TaskSubmission",
    entityId: submissionId,
    after: { points: task.reward.toString(), taskId: full.taskId, auto: !actor },
    ip: actor?.ip,
  });
  await creditReferralQualification(tx, full.userId);
  return { status: "approved", points: task.reward, userId: full.userId, taskTitle: full.task.title };
}

async function preSubmitChecks(tx: Tx, userId: string, taskId: string, reward: bigint, perUserLimit: number, totalSlots: number | null) {
  const cfg = await getConfig();
  const todayStart = startOfUtcDay();
  const today = await tx.taskSubmission.count({ where: { userId, createdAt: { gte: todayStart } } });
  if (today >= cfg.tasks.submissionsPerDayPerUser) throw conflict("You've reached today's submission limit. Try again tomorrow.", "daily_submission_limit");
  const approved = await tx.taskSubmission.count({ where: { taskId, userId, status: "APPROVED" } });
  if (approved >= perUserLimit) throw conflict("You've already completed this task.", "already_completed");
  const pending = await tx.taskSubmission.count({ where: { taskId, userId, status: { in: ["SUBMITTED", "UNDER_REVIEW"] } } });
  if (pending > 0) throw conflict("You already have a submission waiting for review.", "pending_exists");
  if (totalSlots != null) {
    const row = await tx.task.findUniqueOrThrow({ where: { id: taskId }, select: { approvedCount: true } });
    if (row.approvedCount >= totalSlots) throw conflict("This task is full.", "task_full");
  }
  void reward;
}

export async function submitTask(
  userId: string,
  taskId: string,
  payload: SubmitPayload,
  deps: { telegram?: TelegramApi } = {}
): Promise<SubmissionResult> {
  const user = await requireActiveUser(userId);
  const cfg = await getConfig();
  if (!cfg.tasks.enabled) throw conflict("Tasks are paused right now.", "tasks_disabled");
  const task = await prisma.task.findUnique({ where: { id: taskId } });
  if (!task || task.isArchived) throw notFound("Task not found.");
  if (!taskOpen(task)) throw conflict("This task is not available right now.", "task_unavailable");

  const identifier = sanitizeIdentifier(payload.accountIdentifier);
  const note = payload.note ? truncate(String(payload.note).trim(), 500) : null;
  let proof: ProofFile | null = payload.proof ?? null;

  if (task.verification === "VISIT_LINK") {
    throw badRequest("Use the visit verification flow for this task.", "use_visit_flow");
  }
  if (task.verification === "PROOF") {
    if (!proof) throw badRequest("Attach a screenshot as proof for this task.", "proof_required");
    if (!IMAGE_MIMES.has(proof.mime)) throw badRequest("Proof must be a PNG, JPEG, WEBP or GIF image.", "invalid_proof_type");
    if (proof.size <= 0 || proof.size > 5 * 1024 * 1024) throw badRequest("Proof must be smaller than 5 MB.", "invalid_proof_size");
  }
  if (task.verification === "MANUAL" && (!identifier || identifier.length < 2)) {
    throw badRequest("Add the account identifier or username this task needs.", "identifier_required");
  }
  if (task.verification !== "PROOF") proof = null;

  // Telegram membership check happens outside the DB transaction.
  if (task.verification === "AUTO_CHANNEL") {
    if (!task.chatId) throw conflict("This task is misconfigured. Contact support.", "task_misconfigured");
    const api = deps.telegram ?? getTelegramApi();
    try {
      const status = await api.getChatMemberStatus(task.chatId, user.telegramId);
      if (!isMemberStatus(status)) throw badRequest("Join the channel first, then verify again.", "not_member");
    } catch (err) {
      if (err instanceof AppError) throw err;
      if (err instanceof TelegramApiError) {
        if (/user not found|participant/i.test(err.description)) throw badRequest("Join the channel first, then verify again.", "not_member");
        throw new AppError(422, "verification_unavailable", "We can't verify channel membership right now. Please try again later.");
      }
      throw new AppError(422, "verification_unavailable", "We can't verify channel membership right now. Please try again later.");
    }
  }

  return prisma.$transaction(async (tx) => {
    const locked = await lockTaskRow(tx, taskId);
    if (!locked || locked.isArchived || !locked.isActive) throw conflict("This task is not available right now.", "task_unavailable");
    if (locked.endsAt && locked.endsAt < new Date()) throw conflict("This task has ended.", "task_ended");
    if (locked.budget != null && locked.awardedPoints + locked.reward > locked.budget) throw conflict("This task's budget is used up.", "budget_exhausted");
    await preSubmitChecks(tx, userId, taskId, locked.reward, locked.perUserLimit, locked.totalSlots);
    const attempts = await tx.taskSubmission.count({ where: { taskId, userId } });
    let duplicateProof = false;
    if (proof?.hash) {
      const reused = await tx.taskSubmission.count({ where: { proofHash: proof.hash } });
      duplicateProof = reused > 0;
    }
    const submission = await tx.taskSubmission.create({
      data: {
        taskId,
        userId,
        attempt: attempts + 1,
        accountIdentifier: identifier,
        note,
        proofPath: proof?.path ?? null,
        proofMime: proof?.mime ?? null,
        proofSize: proof?.size ?? null,
        proofHash: proof?.hash ?? null,
        duplicateProof,
      },
    });
    await writeAudit(tx, { actorType: "USER", actorId: userId, actorLabel: user.username ?? String(user.telegramId), action: "task.submission.created", entityType: "TaskSubmission", entityId: submission.id, after: { taskId, attempt: attempts + 1, duplicateProof } });
    if (task.verification === "AUTO_CHANNEL") {
      const res = await approveLocked(tx, null, submission.id, "Automatic channel-membership verification");
      return { submission: { id: submission.id, status: "APPROVED" as const, attempt: attempts + 1 }, autoApproved: true, points: res.points };
    }
    await enqueueNotification(tx, { userId, kind: "TASK_SUBMITTED", payload: { taskTitle: task.title }, dedupeKey: `task-submitted:${submission.id}` });
    return { submission: { id: submission.id, status: "SUBMITTED" as const, attempt: attempts + 1 }, autoApproved: false, points: 0n };
  });
}

export async function startVisit(userId: string, taskId: string) {
  const user = await requireActiveUser(userId);
  const task = await prisma.task.findUnique({ where: { id: taskId } });
  if (!task || task.isArchived || !taskOpen(task)) throw notFound("This task is not available.");
  if (task.verification !== "VISIT_LINK" || !task.destinationUrl) throw badRequest("This task doesn't use visit verification.");
  return prisma.$transaction(async (tx) => {
    const locked = await lockTaskRow(tx, taskId);
    if (!locked) throw notFound("Task not found.");
    await preSubmitChecks(tx, userId, taskId, locked.reward, locked.perUserLimit, locked.totalSlots);
    const attempts = await tx.taskSubmission.count({ where: { taskId, userId } });
    const submission = await tx.taskSubmission.create({ data: { taskId, userId, attempt: attempts + 1, visitStartedAt: new Date() } });
    void user;
    return { submissionId: submission.id, destinationUrl: task.destinationUrl, verifyAfterSeconds: VISIT_MIN_SECONDS };
  });
}

export async function verifyVisit(userId: string, submissionId: string) {
  await requireActiveUser(userId);
  return prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<{ id: string; userId: string; taskId: string; status: string; visitStartedAt: Date | null }[]>(
      Prisma.sql`SELECT id, "userId", "taskId", status::text AS status, "visitStartedAt" FROM "TaskSubmission" WHERE id = ${submissionId} FOR UPDATE`
    );
    const sub = rows[0];
    if (!sub || sub.userId !== userId) throw notFound("Submission not found.");
    if (sub.status !== "SUBMITTED") throw conflict("This submission was already reviewed.", "not_reviewable");
    if (!sub.visitStartedAt) throw badRequest("Start the visit first.");
    const elapsed = (Date.now() - sub.visitStartedAt.getTime()) / 1000;
    if (elapsed < VISIT_MIN_SECONDS) throw badRequest(`Stay on the page for at least ${VISIT_MIN_SECONDS} seconds (${Math.ceil(VISIT_MIN_SECONDS - elapsed)}s to go).`, "visit_too_short");
    const task = await tx.task.findUniqueOrThrow({ where: { id: sub.taskId } });
    if (task.verification !== "VISIT_LINK") throw badRequest("This task doesn't use visit verification.");
    const res = await approveLocked(tx, null, submissionId, "Link visit verified");
    return { status: "APPROVED" as const, points: res.points, submissionId };
  });
}

// ---------------------------------------------------------------------------
// Admin review
// ---------------------------------------------------------------------------
export type ReviewAction = "approve" | "reject" | "request_resubmission" | "mark_under_review";

export async function reviewSubmission(actor: ActorCtx, submissionId: string, action: ReviewAction, note?: string) {
  const cleanNote = note ? truncate(String(note).trim(), 500) : "";
  if ((action === "reject" || action === "request_resubmission") && cleanNote.length < 3) throw badRequest("Add a short note explaining the decision.");
  if (action === "approve") {
    return prisma.$transaction((tx) => approveLocked(tx, actor, submissionId, cleanNote || null));
  }
  return prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<{ id: string; status: string; userId: string }[]>(
      Prisma.sql`SELECT id, status::text AS status, "userId" FROM "TaskSubmission" WHERE id = ${submissionId} FOR UPDATE`
    );
    const sub = rows[0];
    if (!sub) throw notFound("Submission not found.");
    if (sub.status === "APPROVED" || sub.status === "EXPIRED") throw conflict("This submission can no longer be changed.", "not_reviewable");
    const full = await tx.taskSubmission.findUniqueOrThrow({ where: { id: submissionId }, include: { task: { select: { title: true } } } });
    if (action === "mark_under_review") {
      if (sub.status !== "SUBMITTED") throw conflict("Only new submissions can be marked under review.");
      await tx.taskSubmission.update({ where: { id: submissionId }, data: { status: "UNDER_REVIEW", reviewedById: actor.id } });
      await writeAudit(tx, { actorType: "ADMIN", actorId: actor.id, actorLabel: actor.label, actorAdminId: actor.id, action: "task.submission.under_review", entityType: "TaskSubmission", entityId: submissionId, ip: actor.ip });
      return { status: "UNDER_REVIEW" as const };
    }
    if (sub.status !== "SUBMITTED" && sub.status !== "UNDER_REVIEW" && !(sub.status === "RESUBMISSION_REQUESTED" && action === "reject")) {
      throw conflict("This submission can't be reviewed again.", "not_reviewable");
    }
    const status = action === "reject" ? "REJECTED" : "RESUBMISSION_REQUESTED";
    await tx.taskSubmission.update({ where: { id: submissionId }, data: { status, reviewedById: actor.id, reviewedAt: new Date(), reviewNote: cleanNote } });
    await enqueueNotification(tx, { userId: sub.userId, kind: "TASK_REJECTED", payload: { taskTitle: full.task.title, reason: cleanNote }, dedupeKey: `task-rejected:${submissionId}:${Date.now()}` });
    await writeAudit(tx, { actorType: "ADMIN", actorId: actor.id, actorLabel: actor.label, actorAdminId: actor.id, action: action === "reject" ? "task.submission.rejected" : "task.submission.resubmission_requested", entityType: "TaskSubmission", entityId: submissionId, before: { status: sub.status }, after: { status, note: cleanNote }, ip: actor.ip });
    return { status };
  });
}

export async function bulkReview(actor: ActorCtx, ids: string[], action: "approve" | "reject", note: string | undefined, confirm: boolean) {
  if (!confirm) throw badRequest("Confirm the bulk action first.");
  if (!Array.isArray(ids) || !ids.length) throw badRequest("Select at least one submission.");
  if (ids.length > 100) throw badRequest("Select at most 100 submissions at a time.");
  if (action === "reject" && (!note || note.trim().length < 3)) throw badRequest("Add a short note explaining the rejection.");
  const results: { id: string; ok: boolean; message?: string }[] = [];
  const dupes =
    action === "approve"
      ? new Set((await prisma.taskSubmission.findMany({ where: { id: { in: Array.from(new Set(ids)) }, duplicateProof: true }, select: { id: true } })).map((r) => r.id))
      : new Set<string>();
  for (const id of Array.from(new Set(ids))) {
    if (dupes.has(id)) {
      results.push({ id, ok: false, message: "Duplicate proof: review it individually." });
      continue;
    }
    try {
      await reviewSubmission(actor, id, action, note);
      results.push({ id, ok: true });
    } catch (err) {
      results.push({ id, ok: false, message: err instanceof Error ? err.message : "Failed" });
    }
  }
  await writeAudit(prisma, { actorType: "ADMIN", actorId: actor.id, actorLabel: actor.label, actorAdminId: actor.id, action: `task.submission.bulk_${action}`, entityType: "TaskSubmission", entityId: null, after: { ids: ids.slice(0, 100), approved: results.filter((r) => r.ok).length }, ip: actor.ip });
  return { requested: ids.length, succeeded: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok), results };
}

export async function listSubmissionsAdmin(filters: { status?: string; taskId?: string; userId?: string; duplicateOnly?: boolean; page?: number; pageSize?: number } = {}) {
  const pageSize = Math.min(100, Math.max(5, filters.pageSize ?? 25));
  const page = Math.max(1, filters.page ?? 1);
  const where: Prisma.TaskSubmissionWhereInput = {};
  if (filters.status && filters.status !== "all") {
    if (filters.status === "pending") where.status = { in: ["SUBMITTED", "UNDER_REVIEW"] };
    else where.status = filters.status as never;
  }
  if (filters.taskId) where.taskId = filters.taskId;
  if (filters.userId) where.userId = filters.userId;
  if (filters.duplicateOnly) where.duplicateProof = true;
  const [items, total, groups] = await Promise.all([
    prisma.taskSubmission.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: {
        task: { select: { id: true, title: true, reward: true, verification: true, category: true, isCompulsory: true } },
        user: { select: { id: true, telegramId: true, username: true, firstName: true, photoUrl: true, status: true } },
      },
    }),
    prisma.taskSubmission.count({ where }),
    prisma.taskSubmission.groupBy({ by: ["status"], _count: { _all: true } }),
  ]);
  return { items, total, page, pageSize, counts: Object.fromEntries(groups.map((g) => [g.status, g._count._all])) };
}

export async function submissionDetailAdmin(id: string) {
  const sub = await prisma.taskSubmission.findUnique({
    where: { id },
    include: {
      task: true,
      user: { select: { id: true, telegramId: true, username: true, firstName: true, lastName: true, photoUrl: true, status: true, createdAt: true } },
    },
  });
  if (!sub) throw notFound("Submission not found.");
  const sameHash = sub.proofHash ? await prisma.taskSubmission.count({ where: { proofHash: sub.proofHash, id: { not: id } } }) : 0;
  return { ...sub, sameHashCount: sameHash };
}

export async function proofForSubmission(id: string) {
  const sub = await prisma.taskSubmission.findUnique({ where: { id }, select: { proofPath: true, proofMime: true } });
  if (!sub?.proofPath) throw notFound("No proof attached.");
  return sub;
}

export async function expireOverdueSubmissions(): Promise<number> {
  const now = new Date();
  const r = await prisma.taskSubmission.updateMany({
    where: { status: { in: ["SUBMITTED", "UNDER_REVIEW"] }, task: { endsAt: { lt: now } } },
    data: { status: "EXPIRED" },
  });
  return r.count;
}
