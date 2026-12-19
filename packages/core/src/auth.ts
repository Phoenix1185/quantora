import { SignJWT, jwtVerify } from "jose";
import bcrypt from "bcryptjs";
import { prisma } from "./db";
import { getJwtSecret } from "./env";
import { unauthorized, badRequest, tooMany } from "./errors";
import { hit } from "./rateLimit";
import { writeAudit } from "./audit";
import { addMs } from "./utils";

const ISS = "quantora";
const enc = new TextEncoder();

function key(): Uint8Array {
  return enc.encode(getJwtSecret());
}

// ---------------------------------------------------------------------------
// Mini App user sessions
// ---------------------------------------------------------------------------
export async function signUserSession(userId: string): Promise<string> {
  return new SignJWT({ typ: "user" })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuer(ISS)
    .setAudience("quantora-mini")
    .setSubject(userId)
    .setIssuedAt()
    .setExpirationTime("7d")
    .sign(key());
}

export async function verifyUserSession(token: string | undefined | null): Promise<string> {
  if (!token) throw unauthorized("Sign in first.");
  try {
    const { payload } = await jwtVerify(token, key(), { issuer: ISS, audience: "quantora-mini", algorithms: ["HS256"] });
    if (payload.typ !== "user" || typeof payload.sub !== "string" || !payload.sub) throw unauthorized("Session is not valid.");
    return payload.sub;
  } catch (err) {
    if (err instanceof Error && err.name === "AppError") throw err;
    throw unauthorized("Your session expired. Reopen the app.", "session_expired");
  }
}

// ---------------------------------------------------------------------------
// Admin panel sessions (email + password, server-side session records)
// ---------------------------------------------------------------------------
export type AdminRole = "SUPER_ADMIN" | "TASK_MANAGER" | "MARKETING" | "SUPPORT" | "ANALYST";
export const ADMIN_ROLES: AdminRole[] = ["SUPER_ADMIN", "TASK_MANAGER", "MARKETING", "SUPPORT", "ANALYST"];

export type Permission =
  | "users.read"
  | "users.manage"
  | "points.manage"
  | "withdrawals.manage"
  | "tasks.read"
  | "tasks.manage"
  | "tasks.review"
  | "gifts.manage"
  | "broadcasts.manage"
  | "support.manage"
  | "settings.manage"
  | "staff.manage"
  | "audit.read"
  | "reports.read"
  | "referrals.read";

const ALL_PERMS: Permission[] = [
  "users.read",
  "users.manage",
  "points.manage",
  "withdrawals.manage",
  "tasks.read",
  "tasks.manage",
  "tasks.review",
  "gifts.manage",
  "broadcasts.manage",
  "support.manage",
  "settings.manage",
  "staff.manage",
  "audit.read",
  "reports.read",
  "referrals.read",
];

export const ROLE_PERMISSIONS: Record<AdminRole, readonly Permission[]> = {
  SUPER_ADMIN: ALL_PERMS,
  TASK_MANAGER: ["users.read", "tasks.read", "tasks.manage", "tasks.review", "reports.read"],
  MARKETING: ["users.read", "broadcasts.manage", "gifts.manage", "reports.read", "referrals.read"],
  SUPPORT: ["users.read", "support.manage"],
  ANALYST: ["users.read", "tasks.read", "audit.read", "reports.read", "referrals.read"],
};

export function hasPermission(role: string, perm: Permission): boolean {
  const perms = ROLE_PERMISSIONS[role as AdminRole];
  return !!perms && perms.includes(perm);
}

export const ADMIN_COOKIE = "q_admin_session";
export const ADMIN_SESSION_HOURS = 12;

export function adminCookieOptions(): { httpOnly: true; sameSite: "lax" | "none"; secure: boolean; path: "/"; maxAge: number } {
  const secure = (process.env.COOKIE_SECURE ?? "true").toLowerCase() !== "false";
  return {
    httpOnly: true,
    sameSite: secure ? "none" : "lax",
    secure,
    path: "/",
    maxAge: ADMIN_SESSION_HOURS * 3600,
  };
}

export interface SessionMeta {
  ip?: string;
  userAgent?: string;
}

export async function createAdminSession(adminId: string, meta: SessionMeta = {}): Promise<{ token: string; sessionId: string }> {
  const session = await prisma.adminSession.create({
    data: { adminId, expiresAt: addMs(new Date(), ADMIN_SESSION_HOURS * 3600_000), ip: meta.ip ?? null, userAgent: (meta.userAgent ?? "").slice(0, 300) },
    select: { id: true },
  });
  const token = await new SignJWT({ typ: "admin", sid: session.id })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuer(ISS)
    .setAudience("quantora-admin")
    .setSubject(adminId)
    .setIssuedAt()
    .setExpirationTime(`${ADMIN_SESSION_HOURS}h`)
    .sign(key());
  return { token, sessionId: session.id };
}

export interface AdminSessionContext {
  admin: { id: string; email: string; name: string; role: AdminRole; isActive: boolean; telegramId: bigint | null };
  sessionId: string;
}

export async function verifyAdminSession(token: string | undefined | null): Promise<AdminSessionContext> {
  if (!token) throw unauthorized("Sign in to continue.", "admin_unauthorized");
  let payload: { typ?: unknown; sid?: unknown; sub?: string };
  try {
    const verified = await jwtVerify(token, key(), { issuer: ISS, audience: "quantora-admin", algorithms: ["HS256"] });
    payload = verified.payload as typeof payload;
  } catch {
    throw unauthorized("Admin session expired. Sign in again.", "admin_session_expired");
  }
  if (payload.typ !== "admin" || typeof payload.sid !== "string" || typeof payload.sub !== "string") {
    throw unauthorized("Admin session is not valid.", "admin_unauthorized");
  }
  const session = await prisma.adminSession.findUnique({
    where: { id: payload.sid },
    include: { admin: { select: { id: true, email: true, name: true, role: true, isActive: true, telegramId: true } } },
  });
  if (!session || session.adminId !== payload.sub) throw unauthorized("Admin session is not valid.", "admin_unauthorized");
  if (session.revokedAt || session.expiresAt.getTime() < Date.now()) throw unauthorized("Admin session expired. Sign in again.", "admin_session_expired");
  if (!session.admin.isActive) throw unauthorized("This staff account is disabled.", "admin_disabled");
  return { admin: { ...session.admin, role: session.admin.role as AdminRole }, sessionId: session.id };
}

export async function revokeAdminSession(sessionId: string): Promise<void> {
  await prisma.adminSession.updateMany({ where: { id: sessionId, revokedAt: null }, data: { revokedAt: new Date() } });
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 12);
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export function passwordProblem(password: string): string | null {
  if (password.length < 10) return "Password must be at least 10 characters.";
  if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) return "Password must contain letters and numbers.";
  return null;
}

const DUMMY_HASH = "$2b$12$C6UzMDM.H6dfI/f/IKcEeO1zGZ0h4kQ9n2n7nS2y5p1Lz7mQ0V7G2";

export async function loginAdmin(
  emailInput: string,
  password: string,
  meta: SessionMeta = {}
): Promise<{ token: string; admin: AdminSessionContext["admin"] }> {
  const email = emailInput.trim().toLowerCase();
  if (!email || email.length > 200 || !password || password.length > 200) throw badRequest("Enter your email and password.");
  const ip = meta.ip ?? "unknown";
  const r1 = hit(`admin-login:ip:${ip}`, 10, 15 * 60_000);
  const r2 = hit(`admin-login:email:${email}`, 5, 15 * 60_000);
  if (!r1.ok || !r2.ok) {
    await writeAudit(prisma, { actorType: "SYSTEM", action: "admin.login.rate_limited", entityType: "AdminUser", entityId: email, ip });
    throw tooMany("Too many sign-in attempts. Wait 15 minutes and try again.", Math.max(r1.retryAfterMs, r2.retryAfterMs));
  }
  const admin = await prisma.adminUser.findUnique({ where: { email } });
  const ok = await verifyPassword(password, admin?.passwordHash ?? DUMMY_HASH);
  if (!admin || !ok || !admin.isActive) {
    await writeAudit(prisma, { actorType: "SYSTEM", action: "admin.login.failed", entityType: "AdminUser", entityId: email, ip });
    throw unauthorized("Email or password is incorrect.", "invalid_credentials");
  }
  const session = await createAdminSession(admin.id, meta);
  await prisma.adminUser.update({ where: { id: admin.id }, data: { lastLoginAt: new Date() } });
  await writeAudit(prisma, { actorType: "ADMIN", actorAdminId: admin.id, actorId: admin.id, actorLabel: admin.email, action: "admin.login", entityType: "AdminUser", entityId: admin.id, ip });
  return {
    token: session.token,
    admin: { id: admin.id, email: admin.email, name: admin.name, role: admin.role as AdminRole, isActive: admin.isActive, telegramId: admin.telegramId },
  };
}
