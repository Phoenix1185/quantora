import { userHistory } from "@quantora/core";
import { json, userRoute } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = userRoute(async (userId, req) => {
  const cursor = new URL(req.url).searchParams.get("cursor") ?? undefined;
  return json(await userHistory(userId, { cursor, limit: 20 }));
}, { limit: 60 });
