import { createBroadcast, listBroadcasts } from "@quantora/core";
import { adminRoute } from "@/lib/adminGuard";
import { json, readJson } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = adminRoute("broadcasts.manage", async (_a, req) => {
  const p = new URL(req.url).searchParams;
  return json(await listBroadcasts({ status: p.get("status") ?? undefined, page: Number(p.get("page") ?? 1), pageSize: Number(p.get("pageSize") ?? 20) }));
});

export const POST = adminRoute("broadcasts.manage", async (admin, req) => json(await createBroadcast(admin.actor, (await readJson(req)) as never), { status: 201 }), { limit: 30 });
