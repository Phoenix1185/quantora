import { badRequest, reviewSubmission, submissionDetailAdmin } from "@quantora/core";
import { adminRoute } from "@/lib/adminGuard";
import { json, readJson } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };
const ACTIONS = ["approve", "reject", "request_resubmission", "mark_under_review"] as const;

export const GET = adminRoute<Ctx>("tasks.read", async (_a, _req, ctx) => {
  const { id } = await ctx.params;
  return json(await submissionDetailAdmin(id));
});

export const POST = adminRoute<Ctx>("tasks.review", async (admin, req, ctx) => {
  const { id } = await ctx.params;
  const body = (await readJson(req)) as { action?: unknown; note?: unknown };
  const action = ACTIONS.find((a) => a === body.action);
  if (!action) throw badRequest("Unknown review action.");
  const note = typeof body.note === "string" ? body.note : undefined;
  return json(await reviewSubmission(admin.actor, id, action, note));
}, { limit: 120 });
