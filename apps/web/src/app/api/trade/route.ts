import { getConfig } from "@quantora/core";
import { json, userRoute } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Live execution of orders is intentionally not implemented: the trade tab is a market preview. */
export const POST = userRoute(async () => json({ ok: false, preview: true, message: "Trading here is preview. No real orders are placed and points are never used." }), { limit: 30 });
