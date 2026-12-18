import { badRequest, getUserSupport, sendUserSupportMessage } from "@quantora/core";
import { json, readJson, userRoute } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = userRoute(async (userId) => json({ ticket: await getUserSupport(userId) }), { limit: 90 });

export const POST = userRoute(async (userId, req) => {
  const body = (await readJson(req)) as { message?: unknown };
  if (typeof body.message !== "string" || body.message.trim().length < 2 || body.message.length > 2000) {
    throw badRequest("Write a short message (2–2000 characters).");
  }
  const ticket = await sendUserSupportMessage(userId, body.message);
  return json({ ticket: await getUserSupport(userId), id: ticket.id });
}, { limit: 10, windowMs: 10 * 60_000, });
