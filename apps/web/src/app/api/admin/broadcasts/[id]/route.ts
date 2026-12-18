import { broadcastDetail, updateBroadcastDraft } from "@quantora/core";
import { adminRoute } from "@/lib/adminGuard";
import { json, readJson } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = adminRoute<{ params: Promise<{ id: string }> }>("broadcasts.manage", async (_a, _req, ctx) => {
  const { id } = await ctx.params;
  return json(await broadcastDetail(id));
}, { limit: 60 });

export const PATCH = adminRoute<{ params: Promise<{ id: string }> }>("broadcasts.manage", async (admin, req, ctx) => {
  const { id } = await ctx.params;
  return json(await updateBroadcastDraft(admin.actor, id, (await readJson(req)) as never));
}, { limit: 60 });
