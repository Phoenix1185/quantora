import { badRequest, cancelBroadcast, pauseBroadcast, queueBroadcast, resumeBroadcast, retryFailedBroadcast, testSendBroadcast } from "@quantora/core";
import { adminRoute } from "@/lib/adminGuard";
import { json, readJson } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = adminRoute<{ params: Promise<{ id: string }> }>("broadcasts.manage", async (admin, req, ctx) => {
  const { id } = await ctx.params;
  const body = (await readJson(req)) as { action?: unknown; scheduledAt?: unknown };
  switch (body.action) {
    case "queue": {
      const at = typeof body.scheduledAt === "string" ? new Date(body.scheduledAt) : null;
      await queueBroadcast(admin.actor, id, at && Number.isFinite(at.getTime()) ? at : null);
      break;
    }
    case "pause":
      await pauseBroadcast(admin.actor, id);
      break;
    case "resume":
      await resumeBroadcast(admin.actor, id);
      break;
    case "cancel":
      await cancelBroadcast(admin.actor, id);
      break;
    case "retry":
      return json({ queued: await retryFailedBroadcast(admin.actor, id) });
    case "test":
      await testSendBroadcast({ ...admin.actor, telegramId: admin.admin.telegramId }, id);
      return json({ ok: true, message: "Test message queued to your Telegram." });
    default:
      throw badRequest("Unknown broadcast action.");
  }
  return json({ ok: true });
}, { limit: 60 });
