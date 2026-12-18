import { tooMany } from "./errors";

const hits = new Map<string, number[]>();
let lastSweep = Date.now();

function sweep(now: number): void {
  if (now - lastSweep < 60_000) return;
  lastSweep = now;
  for (const [key, arr] of hits) {
    if (arr.length === 0 || arr[arr.length - 1] < now - 3_600_000) hits.delete(key);
  }
  if (hits.size > 50_000) {
    // pathological key growth: drop oldest entries wholesale
    const keys = Array.from(hits.keys()).slice(0, hits.size - 40_000);
    for (const k of keys) hits.delete(k);
  }
}

export interface RateResult {
  ok: boolean;
  remaining: number;
  retryAfterMs: number;
}

/** Fixed-window style limiter using a sliding timestamp array. Per-process. */
export function hit(key: string, limit: number, windowMs: number, now: number = Date.now()): RateResult {
  sweep(now);
  const arr = (hits.get(key) ?? []).filter((t) => t > now - windowMs);
  if (arr.length >= limit) {
    const retry = Math.max(0, arr[0] + windowMs - now);
    hits.set(key, arr);
    return { ok: false, remaining: 0, retryAfterMs: retry };
  }
  arr.push(now);
  hits.set(key, arr);
  return { ok: true, remaining: limit - arr.length, retryAfterMs: 0 };
}

export function check(key: string, limit: number, windowMs: number, message?: string): void {
  const r = hit(key, limit, windowMs);
  if (!r.ok) throw tooMany(message, r.retryAfterMs);
}

export function resetRateLimits(): void {
  hits.clear();
}

/** Best-effort client IP from proxy headers (ALB / CloudFront / Caddy). */
export function clientIp(headers: Headers): string {
  const fwd = headers.get("x-forwarded-for");
  if (fwd) {
    const first = fwd.split(",")[0]?.trim();
    if (first) return first;
  }
  return headers.get("x-real-ip") ?? "unknown";
}
