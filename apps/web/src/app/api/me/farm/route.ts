import { farmHistory, getFarmView, requireRealMoneyEnabled } from "@quantora/core";
import { json, userRoute } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = userRoute(async (userId) => {
  requireRealMoneyEnabled();
  const [view, history] = await Promise.all([getFarmView(userId), farmHistory(userId, 15)]);
  return json({ view, history });
}, { limit: 180 });
