import { badRequest, claimFarm } from "@quantora/core";
import { json, readJson, userRoute } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = userRoute(async (userId, req) => {
  const body = (await readJson(req)) as { key?: unknown };
  if (typeof body.key !== "string" || !/^[A-Za-z0-9:_.-]{6,140}$/.test(body.key)) throw badRequest("Missing claim key.");
  const result = await claimFarm(userId, body.key);
  return json(result);
}, { limit: 20, windowMs: 60_000 });
