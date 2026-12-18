import { badRequest, redeemPromoCode } from "@quantora/core";
import { json, readJson, userRoute } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = userRoute(async (userId, req) => {
  const body = (await readJson(req)) as { code?: unknown };
  if (typeof body.code !== "string" || !body.code.trim() || body.code.length > 40) throw badRequest("Enter a promo code.");
  return json(await redeemPromoCode(userId, body.code));
}, { limit: 10, windowMs: 5 * 60_000 });
