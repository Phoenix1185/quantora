import { cookies, headers } from "next/headers";
import { NextResponse } from "next/server";
import {
  AppError,
  badRequest,
  check,
  clientIp,
  forbidden,
  serializeForJson,
  signUserSession,
  toPublicError,
  verifyUserSession,
  unauthorized,
} from "@quantora/core";

export const USER_COOKIE = "q_session";
export const CSRF_HEADER = "x-quantora-client";

/** JSON response with BigInt/Date-safe serialization. */
export function json(data: unknown, init: ResponseInit = {}): NextResponse {
  return NextResponse.json(serializeForJson(data ?? null), {
    ...init,
    headers: { "cache-control": "no-store", ...(init.headers as Record<string, string> | undefined) },
  });
}

export function fail(err: unknown): NextResponse {
  const { status, body } = toPublicError(err);
  if (status >= 500) console.error("[api]", (err as Error)?.stack ?? err);
  return NextResponse.json(body, { status, headers: { "cache-control": "no-store" } });
}

/** Wrap a route handler so AppErrors become clean JSON responses. */
export function handle<Ctx>(fn: (req: Request, ctx: Ctx) => Promise<Response> | Response) {
  return async (req: Request, ctx: Ctx): Promise<Response> => {
    try {
      return await fn(req, ctx);
    } catch (err) {
      return fail(err);
    }
  };
}

export async function readJson(req: Request): Promise<unknown> {
  const type = req.headers.get("content-type") ?? "";
  if (!type.includes("application/json")) {
    const text = await req.text();
    if (!text) return {};
    try {
      return JSON.parse(text);
    } catch {
      throw badRequest("Request body must be valid JSON.");
    }
  }
  try {
    return await req.json();
  } catch {
    throw badRequest("Request body must be valid JSON.");
  }
}

/** Custom-header CSRF defence: browsers must preflight cross-site requests that set it. */
export function assertSameClient(req: Request): void {
  if (req.headers.get(CSRF_HEADER) !== "web") throw forbidden("Request blocked (missing client header).", "csrf");
}

export async function currentUserId(): Promise<string> {
  const store = await cookies();
  return verifyUserSession(store.get(USER_COOKIE)?.value);
}

export async function startUserSession(userId: string): Promise<void> {
  const token = await signUserSession(userId);
  const secure = (process.env.COOKIE_SECURE ?? "true").toLowerCase() !== "false";
  (await cookies()).set(USER_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure,
    path: "/",
    maxAge: 7 * 24 * 3600,
  });
}

export async function endUserSession(): Promise<void> {
  (await cookies()).delete(USER_COOKIE);
}

export async function reqIp(): Promise<string> {
  return clientIp(await headers());
}

/** Rate limit keyed by user id (or IP for unauthenticated calls). */
export function limitUser(key: string, limit: number, windowMs: number, message?: string): void {
  check(`api:${key}`, limit, windowMs, message);
}

export function limitIp(ip: string, key: string, limit: number, windowMs: number, message?: string): void {
  check(`api:${key}:${ip}`, limit, windowMs, message);
}

/** Authenticated user route helper: verifies session, applies rate limit, CSRF for writes. */
export function userRoute<Ctx>(
  fn: (userId: string, req: Request, ctx: Ctx) => Promise<Response>,
  opts: { limit?: number; windowMs?: number; write?: boolean } = {}
) {
  return handle<Ctx>(async (req, ctx) => {
    if (opts.write !== false && req.method !== "GET" && req.method !== "HEAD") assertSameClient(req);
    const userId = await currentUserId().catch(() => {
      throw unauthorized("Your session expired. Reopen the app.", "session_expired");
    });
    if (opts.limit) limitUser(userId, opts.limit, opts.windowMs ?? 60_000);
    return fn(userId, req, ctx);
  });
}

export function isDemoMode(): boolean {
  return (process.env.DEMO_MODE ?? "false").toLowerCase() === "true";
}

export { AppError };
