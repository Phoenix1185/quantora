import { badRequest, reviewRiskEvent } from "@quantora/core";
import { adminRoute } from "@/lib/adminGuard";
import { json, readJson } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = adminRoute<{ params: Promise<{ id: string }> }>("users.manage", async (admin, req, ctx) => {
  const { id } = await ctx.params;
  const body = (await readJson(req)) as { status?: unknown; note?: unknown };
  if (body.status !== "REVIEWED" && body.status !== "DISMISSED" && body.status !== "CONFIRMED") throw badRequest("Invalid risk review status.");
  if (typeof body.note !== "string" || body.note.trim().length < 3) throw badRequest("Add a review note.");
  await reviewRiskEvent(admin.actor, id, body.status, body.note);
  return json({ ok: true });
}, { limit: 60 });
