import { cookies, headers } from "next/headers";
import { ADMIN_COOKIE, adminCookieOptions, clientIp, forbidden, hasPermission, verifyAdminSession, type AdminRole, type Permission } from "@quantora/core";
import { assertSameClient, handle, limitUser } from "./http";

export interface AdminCtx {
  admin: { id: string; email: string; name: string; role: AdminRole; telegramId: bigint | null };
  sessionId: string;
  actor: { id: string; label: string; ip: string };
}

export async function getAdminCtx(): Promise<AdminCtx | null> {
  try {
    const token = (await cookies()).get(ADMIN_COOKIE)?.value;
    const ctx = await verifyAdminSession(token);
    const ip = clientIp(await headers());
    return { admin: ctx.admin, sessionId: ctx.sessionId, actor: { id: ctx.admin.id, label: ctx.admin.email, ip } };
  } catch {
    return null;
  }
}

/** Admin API route: session + permission + CSRF + Origin checks + rate limit. */
export function adminRoute<Ctx>(
  perm: Permission | null,
  fn: (admin: AdminCtx, req: Request, ctx: Ctx) => Promise<Response>,
  opts: { limit?: number; windowMs?: number } = {}
) {
  return handle<Ctx>(async (req, ctx) => {
    const write = req.method !== "GET" && req.method !== "HEAD";
    if (write) {
      assertSameClient(req);
      assertSameOrigin(req);
    }
    const admin = await getAdminCtx();
    if (!admin) throw forbidden("Sign in as staff to continue.", "admin_unauthorized");
    if (perm && !hasPermission(admin.admin.role, perm)) throw forbidden("Your role can't perform this action.", "forbidden");
    limitUser(`admin:${admin.admin.id}`, opts.limit ?? 240, opts.windowMs ?? 60_000, "Too many admin requests. Slow down.");
    return fn(admin, req, ctx);
  });
}

function assertSameOrigin(req: Request): void {
  const origin = req.headers.get("origin");
  if (!origin) return; // non-browser clients cannot ride a victim's cookie
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  try {
    const o = new URL(origin);
    if (!host || o.host !== host) throw forbidden("Cross-site request blocked.", "bad_origin");
  } catch (err) {
    if (err instanceof Error && err.name === "AppError") throw err;
    throw forbidden("Bad origin.", "bad_origin");
  }
}

export function adminCookie(): ReturnType<typeof adminCookieOptions> {
  return adminCookieOptions();
}
