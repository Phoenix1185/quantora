import { ticketDetailAdmin, updateTicketAdmin } from "@quantora/core";
import { adminRoute } from "@/lib/adminGuard";
import { json, readJson } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export const GET = adminRoute<Ctx>("support.manage", async (_a, _req, ctx) => {
  const { id } = await ctx.params;
  return json(await ticketDetailAdmin(id));
});

export const PATCH = adminRoute<Ctx>("support.manage", async (admin, req, ctx) => {
  const { id } = await ctx.params;
  const body = (await readJson(req)) as { status?: unknown; priority?: unknown; assignedToId?: unknown };
  await updateTicketAdmin(admin.actor, id, {
    status: typeof body.status === "string" ? body.status : undefined,
    priority: typeof body.priority === "string" ? body.priority : undefined,
    assignedToId: typeof body.assignedToId === "string" || body.assignedToId === null ? (body.assignedToId as string | null) : undefined,
  });
  return json({ ok: true });
}, { limit: 60 });
