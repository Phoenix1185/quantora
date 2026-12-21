import { badRequest, claimFarmProfit, requireRealMoneyEnabled } from "@quantora/core";
import { json, readJson, userRoute } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = userRoute(async (userId, req) => {
  requireRealMoneyEnabled();
  const body = (await readJson(req)) as { key?: unknown };
  if (typeof body.key !== "string" || !/^[A-Za-z0-9:_.-]{8,64}$/.test(body.key)) throw badRequest("Missing claim key.");
  return json(await claimFarmProfit(userId, body.key));
}, { limit: 20, windowMs: 60_000 });
