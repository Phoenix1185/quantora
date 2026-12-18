import { claimDailyGift } from "@quantora/core";
import { json, userRoute } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = userRoute(async (userId) => json(await claimDailyGift(userId)), { limit: 15 });
