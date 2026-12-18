import { admin as coreAdmin } from "@quantora/core";
import { adminRoute } from "@/lib/adminGuard";
import { json } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = adminRoute("audit.read", async (_a, req) => {
  const p = new URL(req.url).searchParams;
  const date = (k: string) => {
    const v = p.get(k);
    if (!v) return undefined;
    const d = new Date(v);
    return Number.isFinite(d.getTime()) ? d : undefined;
  };
  return json(
    await coreAdmin.auditList({
      q: p.get("q") ?? undefined,
      actorType: p.get("actorType") ?? undefined,
      action: p.get("action") ?? undefined,
      entityType: p.get("entityType") ?? undefined,
      entityId: p.get("entityId") ?? undefined,
      from: date("from"),
      to: date("to"),
      page: Number(p.get("page") ?? 1),
      pageSize: Number(p.get("pageSize") ?? 25),
    })
  );
}, { limit: 60 });
