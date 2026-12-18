import { badRequest, setGiftActive, updateGiftCampaign } from "@quantora/core";
import { adminRoute } from "@/lib/adminGuard";
import { json, readJson } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const PATCH = adminRoute<{ params: Promise<{ id: string }> }>("gifts.manage", async (admin, req, ctx) => {
  const { id } = await ctx.params;
  const body = (await readJson(req)) as { isActive?: unknown } & Record<string, unknown>;
  if (typeof body.isActive === "boolean" && Object.keys(body).length === 1) {
    await setGiftActive(admin.actor, id, body.isActive);
    return json({ ok: true });
  }
  delete body.isActive;
  if (!Object.keys(body).length) throw badRequest("Nothing to update.");
  return json(await updateGiftCampaign(admin.actor, id, body as never));
}, { limit: 60 });
