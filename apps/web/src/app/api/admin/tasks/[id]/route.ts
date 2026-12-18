import { duplicateTask, prisma, notFound, setTaskArchived, taskAnalytics, updateTask } from "@quantora/core";
import { adminRoute } from "@/lib/adminGuard";
import { json, readJson } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export const GET = adminRoute<Ctx>("tasks.read", async (_a, _req, ctx) => {
  const { id } = await ctx.params;
  const task = await prisma.task.findUnique({ where: { id } });
  if (!task) throw notFound("Task not found.");
  return json({ task, analytics: await taskAnalytics(id) });
});

export const PATCH = adminRoute<Ctx>("tasks.manage", async (admin, req, ctx) => {
  const { id } = await ctx.params;
  const body = (await readJson(req)) as { archived?: unknown; duplicate?: unknown } & Record<string, unknown>;
  if (body.duplicate === true) {
    const copy = await duplicateTask(admin.actor, id);
    return json({ id: copy.id });
  }
  if (typeof body.archived === "boolean") {
    await setTaskArchived(admin.actor, id, body.archived);
    return json({ ok: true });
  }
  delete body.archived;
  delete body.duplicate;
  return json(await updateTask(admin.actor, id, body as never));
}, { limit: 60 });
