import { referralOverview } from "@quantora/core";
import { adminRoute } from "@/lib/adminGuard";
import { json } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = adminRoute("referrals.read", async () => json(await referralOverview()), { limit: 60 });
