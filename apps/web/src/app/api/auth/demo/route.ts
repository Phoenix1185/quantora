import { randomInt } from "node:crypto";
import { getOrCreateUser, getProfile, normalizeReferralCode } from "@quantora/core";
import { forbidden } from "@quantora/core";
import { handle, isDemoMode, json, readJson, reqIp, startUserSession } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Creates a throw-away demo account (isDemo = true) so reviewers can explore the
 * Mini App outside Telegram. Disabled unless DEMO_MODE=true.
 */
export const POST = handle(async (req: Request) => {
  if (!isDemoMode()) throw forbidden("Demo mode is turned off on this deployment.", "demo_disabled");
  const ip = await reqIp();
  const body = (await readJson(req).catch(() => ({}))) as { ref?: unknown; name?: unknown };
  const name = typeof body.name === "string" && /^[A-Za-z0-9 _.-]{2,20}$/.test(body.name) ? body.name : "Guest";
  const telegramId = 8_000_000_000_000n + BigInt(randomInt(0, 900_000_000_000));
  const { user } = await getOrCreateUser(
    { telegramId, firstName: `Demo ${name}`, username: null, isDemo: true },
    { refCode: normalizeReferralCode(body.ref), via: "demo", ip }
  );
  await startUserSession(user.id);
  return json({ profile: await getProfile(user.id) });
});
