import { cookies, headers } from "next/headers";
import { ADMIN_COOKIE, beginPasskeyAuthentication, clientIp, finishPasskeyAuthentication, ROLE_PERMISSIONS } from "@quantora/core";
import { assertSameClient, handle, json, readJson } from "@/lib/http";
import { adminCookie } from "@/lib/adminGuard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = handle(async (req: Request) => {
  assertSameClient(req);
  const body = (await readJson(req)) as { action?: string; email?: unknown; challengeId?: unknown; response?: unknown };
  if (body.action === "options") return json(await beginPasskeyAuthentication(String(body.email ?? "")));
  if (body.action === "verify" && typeof body.challengeId === "string" && body.response) {
    const h = await headers();
    const result = await finishPasskeyAuthentication(body.challengeId, body.response as any, { ip: clientIp(h), userAgent: h.get("user-agent") ?? undefined });
    (await cookies()).set(ADMIN_COOKIE, result.token, adminCookie());
    return json({ admin: result.admin, permissions: ROLE_PERMISSIONS[result.admin.role] });
  }
  throw new Error("Invalid passkey login request");
});
