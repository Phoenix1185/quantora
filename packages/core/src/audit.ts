import { serializeForJson, type Db } from "./db";

export type ActorType = "ADMIN" | "USER" | "SYSTEM" | "BOT";

export interface AuditInput {
  actorType: ActorType;
  actorId?: string | null;
  actorLabel?: string | null;
  actorAdminId?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  before?: unknown;
  after?: unknown;
  ip?: string | null;
}

/**
 * Append an immutable audit record.
 *
 * If the referenced admin no longer exists the link is dropped (the audit row is
 * still written), so a deleted staff account can never abort the surrounding
 * transaction. Any other database error is re-thrown: a failed statement inside a
 * Prisma interactive transaction poisons the whole transaction, and swallowing it
 * here would let the caller believe an action succeeded when it was rolled back.
 */
export async function writeAudit(db: Db, input: AuditInput): Promise<void> {
  let actorAdminId: string | null = input.actorAdminId ?? null;
  if (actorAdminId) {
    const exists = await db.adminUser.findUnique({ where: { id: actorAdminId }, select: { id: true } });
    if (!exists) actorAdminId = null;
  }
  try {
    await db.auditLog.create({
      data: {
        actorType: input.actorType,
        actorId: input.actorId ?? null,
        actorLabel: input.actorLabel ?? null,
        actorAdminId,
        action: input.action,
        entityType: input.entityType,
        entityId: input.entityId ?? null,
        before: input.before === undefined ? undefined : (serializeForJson(input.before) as object),
        after: input.after === undefined ? undefined : (serializeForJson(input.after) as object),
        ip: input.ip ?? null,
      },
    });
  } catch (err) {
    console.error("audit_write_failed", { action: input.action, error: String(err) });
    throw err;
  }
}
