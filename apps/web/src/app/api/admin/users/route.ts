import { admin as coreAdmin } from "@quantora/core";
import { adminRoute } from "@/lib/adminGuard";
import { json } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = adminRoute("users.read", async (_admin, req) => {
  const p = new URL(req.url).searchParams;
  return json(
    await coreAdmin.listUsersAdmin({
      q: p.get("q") ?? undefined,
      status: p.get("status") ?? undefined,
      segment: p.get("segment") ?? undefined,
      page: Number(p.get("page") ?? 1),
      pageSize: Number(p.get("pageSize") ?? 25),
    })
  );
});
