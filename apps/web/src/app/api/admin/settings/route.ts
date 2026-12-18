import { getConfig, updateConfig } from "@quantora/core";
import { adminRoute } from "@/lib/adminGuard";
import { json, readJson } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = adminRoute("settings.manage", async () => json(await getConfig()));

export const PUT = adminRoute("settings.manage", async (admin, req) => json(await updateConfig((await readJson(req)) as never, admin.actor.id, { ip: admin.actor.ip })), { limit: 30 });
