import { admin as coreAdmin } from "@quantora/core";
import { adminRoute } from "@/lib/adminGuard";
import { json, readJson } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = adminRoute("staff.manage", async () => json({ items: await coreAdmin.listStaff() }));

export const POST = adminRoute("staff.manage", async (admin, req) => json(await coreAdmin.createStaff(admin.actor, await readJson(req)), { status: 201 }), { limit: 30 });
