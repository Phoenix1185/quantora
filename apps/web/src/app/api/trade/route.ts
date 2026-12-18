import { getConfig } from "@quantora/core";
import { json, userRoute } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Live execution of orders is intentionally not implemented: the trade tab is a simulator. */
export const POST = userRoute(async () => json({ ok: false, simulated: true, message: "Trading here is simulated. No real orders are placed and points are never used." }), { limit: 30 });
