import { getProductionReadiness } from "@quantora/core";
import { adminRoute } from "@/lib/adminGuard";
import { json } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = adminRoute("reports.read", async () => json(getProductionReadiness()), { limit: 30 });
