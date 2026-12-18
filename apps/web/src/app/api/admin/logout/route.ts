import { cookies } from "next/headers";
import { ADMIN_COOKIE, revokeAdminSession } from "@quantora/core";
import { adminRoute } from "@/lib/adminGuard";
import { json } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = adminRoute(null, async (admin) => {
  await revokeAdminSession(admin.sessionId);
  (await cookies()).delete(ADMIN_COOKIE);
  return json({ ok: true });
});
