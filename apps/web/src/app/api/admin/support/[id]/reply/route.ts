import { adminReply, badRequest } from "@quantora/core";
import { adminRoute } from "@/lib/adminGuard";
import { json, readJson } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = adminRoute<{ params: Promise<{ id: string }> }>("support.manage", async (admin, req, ctx) => {
  const { id } = await ctx.params;
  const body = (await readJson(req)) as { message?: unknown };
  if (typeof body.message !== "string" || body.message.trim().length < 2 || body.message.length > 2000) throw badRequest("Write a short reply (2–2000 characters).");
  return json(await adminReply(admin.actor, id, body.message));
}, { limit: 60 });
