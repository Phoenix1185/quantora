import { createHmac, timingSafeEqual } from "node:crypto";
import { AppError, badRequest, unauthorized } from "../errors";
import { sha256Hex } from "../utils";

export interface TelegramUser {
  id: string;
  username?: string;
  firstName?: string;
  lastName?: string;
  languageCode?: string;
  photoUrl?: string;
  isPremium?: boolean;
}

export interface ValidatedInitData {
  user: TelegramUser;
  authDate: Date;
  hash: string;
  /** SHA-256 of the raw launch string, used once per session (replay protection). */
  nonceHash: string;
  startParam?: string;
  queryId?: string;
  raw: string;
}

const USERNAME_RE = /^[A-Za-z0-9_]{3,32}$/;
const LANG_RE = /^[a-z]{2}(?:-[A-Z]{2})?$/;
const MAX_RAW = 8192;

function cleanStr(v: unknown, max: number): string | undefined {
  if (typeof v !== "string") return undefined;
  const s = v.trim();
  return s ? s.slice(0, max) : undefined;
}

function parseTelegramUser(json: string): TelegramUser {
  let obj: Record<string, unknown>;
  try {
    obj = JSON.parse(json) as Record<string, unknown>;
  } catch {
    throw badRequest("Invalid Telegram user payload", "invalid_init_data");
  }
  const rawId = obj.id;
  const idNum = typeof rawId === "number" ? rawId : typeof rawId === "string" ? Number(rawId) : NaN;
  if (!Number.isSafeInteger(idNum) || idNum <= 0) throw badRequest("Invalid Telegram user id", "invalid_init_data");
  const username = typeof obj.username === "string" && USERNAME_RE.test(obj.username) ? obj.username : undefined;
  const photo = cleanStr(obj.photo_url, 512);
  const user: TelegramUser = { id: String(idNum) };
  const first = cleanStr(obj.first_name, 64);
  const last = cleanStr(obj.last_name, 64);
  const lang = cleanStr(obj.language_code, 8);
  if (first) user.firstName = first;
  if (last) user.lastName = last;
  if (lang && LANG_RE.test(lang)) user.languageCode = lang;
  if (username) user.username = username;
  if (photo && /^https:\/\//i.test(photo)) user.photoUrl = photo;
  if (obj.is_premium === true) user.isPremium = true;
  return user;
}

function hmacHex(secret: string | Buffer, data: string): Buffer {
  return createHmac("sha256", secret).update(data).digest();
}

/**
 * Validate Telegram WebApp initData exactly as documented by Telegram:
 *   secret_key = HMAC_SHA256(key="WebAppData", msg=bot_token)
 *   hash       = HMAC_SHA256(key=secret_key, msg=data_check_string)
 * data_check_string is every field except `hash` and `signature`, sorted by key.
 * Older clients omit `signature`; both variants are accepted.
 */
export function validateInitData(
  raw: string,
  botToken: string | undefined,
  opts: { maxAgeSeconds?: number; now?: Date } = {}
): ValidatedInitData {
  if (!botToken) throw new AppError(500, "bot_token_missing", "Telegram bot is not configured on the server.");
  if (!raw || raw.length > MAX_RAW) throw badRequest("Missing or invalid Telegram launch data", "invalid_init_data");

  const params = new URLSearchParams(raw);
  const hash = params.get("hash") ?? "";
  if (!/^[0-9a-f]{64}$/i.test(hash)) throw badRequest("Invalid Telegram launch signature", "invalid_init_data");

  const authDateSec = Number(params.get("auth_date"));
  if (!Number.isFinite(authDateSec) || authDateSec <= 0) throw badRequest("Missing Telegram auth date", "invalid_init_data");
  const now = opts.now ?? new Date();
  const maxAge = opts.maxAgeSeconds ?? 300;
  if (Math.abs(now.getTime() / 1000 - authDateSec) > maxAge) {
    throw unauthorized("Your Telegram session expired. Reopen the app to continue.", "init_data_expired");
  }

  const userRaw = params.get("user");
  if (!userRaw) throw badRequest("Missing Telegram user", "invalid_init_data");
  const user = parseTelegramUser(userRaw);

  const sortedEntries = (excludeSignature: boolean) =>
    Array.from(params.entries())
      .filter(([k]) => k !== "hash" && (!excludeSignature || k !== "signature"))
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const secret = hmacHex("WebAppData", botToken);
  const provided = Buffer.from(hash, "hex");
  const variants = params.has("signature") ? [true, false] : [true];
  const valid = variants.some((excl) => {
    const dcs = sortedEntries(excl)
      .map(([k, v]) => `${k}=${v}`)
      .join("\n");
    const calc = hmacHex(secret, dcs);
    return calc.length === provided.length && timingSafeEqual(calc, provided);
  });
  if (!valid) throw unauthorized("Telegram launch data could not be verified.", "invalid_init_data");

  const queryId = cleanStr(params.get("query_id"), 256);
  const startParamRaw = params.get("start_param");
  const startParam =
    typeof startParamRaw === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(startParamRaw) ? startParamRaw : undefined;

  const out: ValidatedInitData = {
    user,
    authDate: new Date(authDateSec * 1000),
    hash: hash.toLowerCase(),
    nonceHash: sha256Hex(raw),
    raw,
  };
  if (queryId) out.queryId = queryId;
  if (startParam) out.startParam = startParam;
  return out;
}

/** Test helper: build a valid signed initData string the way Telegram does. */
export function buildInitDataForTests(botToken: string, user: Record<string, unknown>, opts: { authDate?: number; extra?: Record<string, string> } = {}): string {
  const fields: Record<string, string> = {
    query_id: "AAH-test-query",
    user: JSON.stringify(user),
    auth_date: String(opts.authDate ?? Math.floor(Date.now() / 1000)),
    ...opts.extra,
  };
  const dcs = Object.entries(fields)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([k, v]) => `${k}=${v}`)
    .join("\n");
  const secret = hmacHex("WebAppData", botToken);
  const hash = hmacHex(secret, dcs).toString("hex");
  const params = new URLSearchParams({ ...fields, hash });
  return params.toString();
}
