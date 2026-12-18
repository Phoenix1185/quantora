import { cookies, headers } from "next/headers";
import { ADMIN_COOKIE, ROLE_PERMISSIONS, clientIp, loginAdmin } from "@quantora/core";
import { assertSameClient, handle, json, readJson } from "@/lib/http";
import { adminCookie } from "@/lib/adminGuard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = handle(async (req: Request) => {
  assertSameClient(req);
  const body = (await readJson(req)) as { email?: unknown; password?: unknown };
  const h = await headers();
  const { token, admin } = await loginAdmin(String(body.email ?? ""), String(body.password ?? ""), {
    ip: clientIp(h),
    userAgent: h.get("user-agent") ?? undefined,
  });
  (await cookies()).set(ADMIN_COOKIE, token, adminCookie());
  return json({ admin: { id: admin.id, email: admin.email, name: admin.name, role: admin.role }, permissions: ROLE_PERMISSIONS[admin.role] });
});
