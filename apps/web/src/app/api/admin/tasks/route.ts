import { createTask, listAdminTasks } from "@quantora/core";
import { adminRoute } from "@/lib/adminGuard";
import { json, readJson } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = adminRoute("tasks.read", async (_a, req) => {
  const p = new URL(req.url).searchParams;
  const status = p.get("status");
  return json(
    await listAdminTasks({
      status: status === "active" || status === "paused" || status === "archived" ? status : undefined,
      q: p.get("q") ?? undefined,
      page: Number(p.get("page") ?? 1),
      pageSize: Number(p.get("pageSize") ?? 20),
    })
  );
});

export const POST = adminRoute("tasks.manage", async (admin, req) => {
  const task = await createTask(admin.actor, (await readJson(req)) as never);
  return json(task, { status: 201 });
}, { limit: 60 });
