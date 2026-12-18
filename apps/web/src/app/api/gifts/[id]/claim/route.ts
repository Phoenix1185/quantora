import { claimCampaignGift } from "@quantora/core";
import { json, userRoute } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = userRoute<{ params: Promise<{ id: string }> }>(async (userId, _req, ctx) => {
  const { id } = await ctx.params;
  return json(await claimCampaignGift(userId, id));
}, { limit: 15 });
