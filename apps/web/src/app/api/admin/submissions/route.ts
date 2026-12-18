import { listSubmissionsAdmin } from "@quantora/core";
import { adminRoute } from "@/lib/adminGuard";
import { json } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = adminRoute("tasks.read", async (_a, req) => {
  const p = new URL(req.url).searchParams;
  return json(
    await listSubmissionsAdmin({
      status: p.get("status") ?? undefined,
      taskId: p.get("taskId") ?? undefined,
      userId: p.get("userId") ?? undefined,
      duplicateOnly: p.get("duplicates") === "1",
      page: Number(p.get("page") ?? 1),
      pageSize: Number(p.get("pageSize") ?? 25),
    })
  );
});
