import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no I, O, 0, 1

export function generateReferralCode(length = 8): string {
  let out = "";
  for (let i = 0; i < length; i++) out += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return out;
}

export function newIdempotencyKey(prefix = "k"): string {
  return `${prefix}_${Date.now().toString(36)}_${randomBytes(12).toString("hex")}`;
}

export function normalizeReferralCode(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const c = input.trim().toUpperCase();
  return /^[A-Z0-9]{4,16}$/.test(c) ? c : null;
}

export function normalizePromoCode(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const c = input.trim().toUpperCase();
  return /^[A-Z0-9_-]{3,32}$/.test(c) ? c : null;
}

export function sha256Hex(input: string | Buffer): string {
  return createHash("sha256").update(input).digest("hex");
}

/** Constant-time comparison for untrusted strings, including mismatched lengths. */
export function timingSafeEqualStrings(a: string, b: string): boolean {
  const left = Buffer.from(a, "utf8");
  const right = Buffer.from(b, "utf8");
  const length = Math.max(left.length, right.length);
  const paddedLeft = Buffer.alloc(length);
  const paddedRight = Buffer.alloc(length);
  left.copy(paddedLeft);
  right.copy(paddedRight);
  const equal = timingSafeEqual(paddedLeft, paddedRight);
  return equal && left.length === right.length;
}

export function utcDayKey(d: Date = new Date()): string {
  return d.toISOString().slice(0, 10);
}

export function startOfUtcDay(d: Date = new Date()): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

export const MINUTE = 60_000;
export const HOUR = 3_600_000;
export const DAY = 86_400_000;

export function addMs(d: Date, ms: number): Date {
  return new Date(d.getTime() + ms);
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

const HTML_ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

export function escapeHtml(input: string): string {
  return input.replace(/[&<>"']/g, (ch) => HTML_ESCAPES[ch] ?? ch);
}

export function truncate(input: string, max: number): string {
  return input.length <= max ? input : `${input.slice(0, Math.max(0, max - 1))}…`;
}

export function formatPoints(value: bigint | number | string): string {
  const units = typeof value === "bigint" ? value : parseQuant(value);
  const sign = units < 0n ? "-" : "";
  const abs = units < 0n ? -units : units;
  const whole = abs / QUANT_SCALE;
  const fraction = String(abs % QUANT_SCALE).padStart(3, "0").replace(/0+$/, "");
  return `${sign}${whole.toLocaleString("en-US")}${fraction ? `.${fraction}` : ""}`;
}

/** QUANT is stored as milli-QUANT units so values such as 0.005 are exact. */
export const QUANT_SCALE = 1000n;

export function parseQuant(value: unknown): bigint {
  if (typeof value === "bigint") return value;
  const raw = String(value ?? "").trim();
  if (!/^-?(?:\d+|\d+\.\d{1,3})$/.test(raw)) throw new Error("Invalid QUANT amount");
  const negative = raw.startsWith("-");
  const normalized = negative ? raw.slice(1) : raw;
  const [whole, fraction = ""] = normalized.split(".");
  const units = BigInt(whole) * QUANT_SCALE + BigInt((fraction + "000").slice(0, 3));
  return negative ? -units : units;
}

export function displayName(u: { firstName?: string | null; username?: string | null; telegramId?: bigint | string }): string {
  if (u.firstName && u.firstName.trim()) return u.firstName.trim();
  if (u.username) return `@${u.username}`;
  return `User ${String(u.telegramId ?? "").slice(-5)}`;
}

export function safeHttpUrl(input: unknown): string | null {
  if (typeof input !== "string" || input.length > 512) return null;
  try {
    const u = new URL(input.trim());
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    return u.toString();
  } catch {
    return null;
  }
}

export function safeTelegramLink(input: unknown): string | null {
  if (typeof input !== "string") return null;
  if (safeHttpUrl(input)) return input.trim();
  if (/^tg:\/\/resolve\?domain=[a-zA-Z0-9_]{4,32}$/.test(input.trim())) return input.trim();
  return null;
}

export function pickInt(value: unknown, fallback: number, min: number, max: number): number {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number.parseInt(value, 10) : NaN;
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(n)));
}

export function maskId(id: bigint | string): string {
  const s = String(id);
  return s.length <= 6 ? s : `${s.slice(0, 3)}…${s.slice(-3)}`;
}
