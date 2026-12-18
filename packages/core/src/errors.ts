export class AppError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown
  ) {
    super(message);
    this.name = "AppError";
  }
}

export const badRequest = (message: string, code = "bad_request", details?: unknown) =>
  new AppError(400, code, message, details);
export const unauthorized = (message = "Sign in first.", code = "unauthorized") =>
  new AppError(401, code, message);
export const forbidden = (message = "You don't have access to this.", code = "forbidden") =>
  new AppError(403, code, message);
export const notFound = (message = "Not found.", code = "not_found") => new AppError(404, code, message);
export const conflict = (message: string, code = "conflict", details?: unknown) =>
  new AppError(409, code, message, details);
export const tooMany = (message = "Too many requests. Slow down and try again.", retryAfterMs = 60_000) =>
  new AppError(429, "rate_limited", message, { retryAfterMs });
export const validationError = (message: string, details?: unknown) =>
  new AppError(422, "validation_error", message, details);

export function isAppError(err: unknown): err is AppError {
  return err instanceof AppError;
}

export function toPublicError(err: unknown): { status: number; body: { error: { code: string; message: string; details?: unknown } } } {
  if (isAppError(err)) {
    return { status: err.status, body: { error: { code: err.code, message: err.message, details: err.details } } };
  }
  return { status: 500, body: { error: { code: "internal_error", message: "Something went wrong on our side." } } };
}

/** Prisma unique-constraint violation helper. */
export function isUniqueViolation(err: unknown, field?: string): boolean {
  const e = err as { code?: string; meta?: { target?: unknown } };
  if (!e || e.code !== "P2002") return false;
  if (!field) return true;
  const target = e.meta?.target;
  const list = Array.isArray(target) ? target.map(String) : typeof target === "string" ? [target] : [];
  return list.some((t) => t === field);
}
