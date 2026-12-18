import { listGifts } from "@quantora/core";
import { json, userRoute } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = userRoute(async (userId) => json(await listGifts(userId)), { limit: 120 });
