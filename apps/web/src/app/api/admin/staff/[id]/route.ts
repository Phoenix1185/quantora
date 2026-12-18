import { admin as coreAdmin } from "@quantora/core";
import { adminRoute } from "@/lib/adminGuard";
import { json, readJson } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const PATCH = adminRoute<{ params: Promise<{ id: string }> }>("staff.manage", async (admin, req, ctx) => {
  const { id } = await ctx.params;
  await coreAdmin.updateStaff(admin.actor, id, await readJson(req));
  return json({ ok: true });
}, { limit: 30 });
