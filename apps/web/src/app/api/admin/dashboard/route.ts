import { admin as coreAdmin } from "@quantora/core";
import { adminRoute } from "@/lib/adminGuard";
import { json } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = adminRoute("reports.read", async () => json(await coreAdmin.dashboardStats()), { limit: 60 });
