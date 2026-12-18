import { badRequest, setUserStatus } from "@quantora/core";
import { adminRoute } from "@/lib/adminGuard";
import { json, readJson } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = adminRoute<{ params: Promise<{ id: string }> }>("users.manage", async (admin, req, ctx) => {
  const { id } = await ctx.params;
  const body = (await readJson(req)) as { status?: unknown; reason?: unknown };
  if (body.status !== "ACTIVE" && body.status !== "RESTRICTED" && body.status !== "SUSPENDED") throw badRequest("Invalid status.");
  if (typeof body.reason !== "string") throw badRequest("Add a reason.");
  await setUserStatus(admin.actor, id, body.status, body.reason);
  return json({ ok: true });
}, { limit: 60 });
