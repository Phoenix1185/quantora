import { adminPauseFarm, adminSetFarmRate, badRequest } from "@quantora/core";
import { adminRoute } from "@/lib/adminGuard";
import { json, readJson } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = adminRoute<{ params: Promise<{ id: string }> }>("users.manage", async (admin, req, ctx) => {
  const { id } = await ctx.params;
  const body = (await readJson(req)) as { rate?: unknown; paused?: unknown; reason?: unknown };
  if (body.rate !== undefined) {
    if (body.rate !== null && (typeof body.rate !== "number" || !Number.isFinite(body.rate))) throw badRequest("Rate must be a number or null.");
    await adminSetFarmRate(admin.actor, id, body.rate as number | null);
  }
  if (body.paused !== undefined) {
    if (typeof body.paused !== "boolean") throw badRequest("paused must be true or false.");
    await adminPauseFarm(admin.actor, id, body.paused, typeof body.reason === "string" && body.reason.trim() ? body.reason.trim() : "Paused by staff");
  }
  return json({ ok: true });
}, { limit: 60 });
