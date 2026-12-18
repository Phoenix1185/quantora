import { createGiftCampaign, listAdminGifts } from "@quantora/core";
import { adminRoute } from "@/lib/adminGuard";
import { json, readJson } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = adminRoute("gifts.manage", async () => json({ items: await listAdminGifts() }));

export const POST = adminRoute("gifts.manage", async (admin, req) => json(await createGiftCampaign(admin.actor, (await readJson(req)) as never), { status: 201 }), { limit: 60 });
