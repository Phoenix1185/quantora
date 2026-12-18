import { admin as coreAdmin } from "@quantora/core";
import { adminRoute } from "@/lib/adminGuard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = adminRoute("reports.read", async (_a, req) => {
  const p = new URL(req.url).searchParams;
  const d = (k: string) => {
    const v = p.get(k);
    if (!v) return undefined;
    const dt = new Date(v);
    return Number.isFinite(dt.getTime()) ? dt : undefined;
  };
  const csv = await coreAdmin.exportLedgerCsv({ from: d("from"), to: d("to"), kind: p.get("kind") ?? undefined, userId: p.get("userId") ?? undefined });
  return new Response("\uFEFF" + csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="quantora-ledger-${new Date().toISOString().slice(0, 10)}.csv"`,
      "cache-control": "no-store",
    },
  });
}, { limit: 5, windowMs: 60_000 });
