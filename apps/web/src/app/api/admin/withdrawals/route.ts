import { listUsdtWithdrawals } from "@quantora/core";
import { adminRoute } from "@/lib/adminGuard"; import { json } from "@/lib/http";
export const runtime = "nodejs"; export const dynamic = "force-dynamic";
export const GET = adminRoute("withdrawals.manage", async (_a, req) => { const s = new URL(req.url).searchParams.get("status"); return json({ items: await listUsdtWithdrawals({ status: s === "PENDING" || s === "APPROVED" || s === "SENT" || s === "REJECTED" ? s : undefined }) }); });
