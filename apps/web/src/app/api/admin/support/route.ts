import { listTicketsAdmin } from "@quantora/core";
import { adminRoute } from "@/lib/adminGuard";
import { json } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = adminRoute("support.manage", async (_a, req) => {
  const p = new URL(req.url).searchParams;
  return json(await listTicketsAdmin({ status: p.get("status") ?? undefined, priority: p.get("priority") ?? undefined, q: p.get("q") ?? undefined, page: Number(p.get("page") ?? 1) }));
});
