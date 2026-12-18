import { readFileSync, existsSync } from "node:fs";
import path from "node:path";

/** Minimal .env loader so the bot process works without extra tooling. */
export function loadEnvFile(file = path.resolve(process.cwd(), ".env")): void {
  if (!existsSync(file)) return;
  const text = readFileSync(file, "utf8");
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
    if (process.env[key] !== undefined) continue;
    let value = line.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    process.env[key] = value;
  }
}

export function env(name: string, fallback?: string): string {
  const v = process.env[name];
  if (v !== undefined && v !== "") return v;
  if (fallback !== undefined) return fallback;
  throw new Error(`Missing required environment variable ${name}`);
}

export function envInt(name: string, fallback: number): number {
  const v = process.env[name];
  if (!v) return fallback;
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) ? n : fallback;
}

export function envBool(name: string, fallback: boolean): boolean {
  const v = process.env[name];
  if (v === undefined || v === "") return fallback;
  return ["1", "true", "yes", "on"].includes(v.toLowerCase());
}

export function isProduction(): boolean {
  return process.env.NODE_ENV === "production";
}

export const JWT_SECRET_MIN_LENGTH = 32;

export function getJwtSecret(): string {
  const s = env("JWT_SECRET", isProduction() ? undefined : "dev-only-insecure-secret-change-me-please-000");
  if (s.length < JWT_SECRET_MIN_LENGTH) {
    throw new Error("JWT_SECRET must be at least 32 characters long");
  }
  return s;
}

export function getBotToken(): string | undefined {
  const t = process.env.BOT_TOKEN?.trim();
  return t ? t : undefined;
}

export function getAppUrl(): string {
  return env("APP_URL", "http://localhost:3000").replace(/\/+$/, "");
}

export function adminTelegramIds(): bigint[] {
  return (process.env.ADMIN_TELEGRAM_IDS ?? "")
    .split(/[,\s]+/)
    .filter(Boolean)
    .map((s) => {
      try {
        return BigInt(s.trim());
      } catch {
        return null;
      }
    })
    .filter((x): x is bigint => x !== null);
}
