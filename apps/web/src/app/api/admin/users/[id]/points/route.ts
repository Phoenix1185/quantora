import { adminLedgerAction, badRequest } from "@quantora/core";
import { adminRoute } from "@/lib/adminGuard";
import { json, readJson } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ACTIONS = ["credit", "debit", "freeze", "unfreeze"] as const;

export const POST = adminRoute<{ params: Promise<{ id: string }> }>("points.manage", async (admin, req, ctx) => {
  const { id } = await ctx.params;
  const body = (await readJson(req)) as { action?: unknown; amount?: unknown; reason?: unknown };
  const action = ACTIONS.find((a) => a === body.action);
  if (!action) throw badRequest("Invalid action.");
  const amount = typeof body.amount === "string" || typeof body.amount === "number" ? String(body.amount).trim() : "";
  if (!/^\d{1,12}$/.test(amount)) throw badRequest("Amount must be a whole number.");
  if (typeof body.reason !== "string" || body.reason.trim().length < 3) throw badRequest("Add a reason (at least 3 characters).");
  const res = await adminLedgerAction({ adminId: admin.actor.id, actorLabel: admin.actor.label, userId: id, action, amount: BigInt(amount), reason: body.reason, ip: admin.actor.ip });
  return json(res);
}, { limit: 60 });
