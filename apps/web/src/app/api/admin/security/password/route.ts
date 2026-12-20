import { changeAdminPassword } from "@quantora/core";
import { adminRoute } from "@/lib/adminGuard";
import { badRequest } from "@quantora/core";
import { json, readJson } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = adminRoute(null, async (a, req) => {
  const body = (await readJson(req)) as { current?: unknown; next?: unknown; code?: unknown };
  if (typeof body.current !== "string" || typeof body.next !== "string" || typeof body.code !== "string") throw badRequest("Current password, new password, and 2FA code are required.");
  await changeAdminPassword(a.admin.id, body.current, body.next, body.code);
  return json({ ok: true, message: "Password changed. All previous sessions were revoked; sign in again." });
});
