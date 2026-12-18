import { badRequest, bulkReview } from "@quantora/core";
import { adminRoute } from "@/lib/adminGuard";
import { json, readJson } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = adminRoute("tasks.review", async (admin, req) => {
  const body = (await readJson(req)) as { ids?: unknown; action?: unknown; note?: unknown; confirm?: unknown };
  if (!Array.isArray(body.ids) || body.ids.some((x) => typeof x !== "string")) throw badRequest("ids must be a list of submission ids.");
  if (body.action !== "approve" && body.action !== "reject") throw badRequest("Invalid bulk action.");
  return json(
    await bulkReview(admin.actor, body.ids as string[], body.action, typeof body.note === "string" ? body.note : undefined, body.confirm === true)
  );
}, { limit: 10, windowMs: 60_000 });
