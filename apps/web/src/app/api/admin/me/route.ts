import { ROLE_PERMISSIONS } from "@quantora/core";
import { adminRoute } from "@/lib/adminGuard";
import { json } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = adminRoute(null, async (admin) =>
  json({ admin: admin.admin, permissions: ROLE_PERMISSIONS[admin.admin.role] })
);
