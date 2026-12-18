import { getReferralSummary, referralTreeForUser } from "@quantora/core";
import { json, userRoute } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = userRoute(async (userId) => {
  const [summary, tree] = await Promise.all([getReferralSummary(userId), referralTreeForUser(userId)]);
  return json({ summary, tree });
}, { limit: 90 });
