import { admin as coreAdmin } from "@quantora/core";
import { adminRoute } from "@/lib/adminGuard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = adminRoute("users.read", async (_a, req) => {
  const csv = await coreAdmin.exportUsersCsv({ status: new URL(req.url).searchParams.get("status") ?? undefined });
  return new Response("\uFEFF" + csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="quantora-users-${new Date().toISOString().slice(0, 10)}.csv"`,
      "cache-control": "no-store",
    },
  });
}, { limit: 5, windowMs: 60_000 });
