import { admin as coreAdmin } from "@quantora/core";
import { adminRoute } from "@/lib/adminGuard";
import { json } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = adminRoute<{ params: Promise<{ id: string }> }>("withdrawals.manage", async (_admin, _req, ctx) => {
  const { id } = await ctx.params;
  return json(await coreAdmin.withdrawalReviewAdmin(id));
});
