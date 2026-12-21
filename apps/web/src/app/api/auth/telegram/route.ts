import { getBotToken, getOrCreateUser, getProfile, recordAccessSignal, requireActiveUser, validateInitData, badRequest } from "@quantora/core";
import { handle, json, limitIp, readJson, reqIp, startUserSession } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Exchanges Telegram Mini App `initData` for a server-side session cookie. */
export const POST = handle(async (req: Request) => {
  const ip = await reqIp();
  limitIp(ip, "auth-telegram", 30, 10 * 60_000, "Too many sign-in attempts. Try again shortly.");
  const body = (await readJson(req)) as { initData?: unknown; deviceId?: unknown };
  if (typeof body.initData !== "string" || !body.initData) throw badRequest("Missing Telegram launch data.");
  const data = validateInitData(body.initData, getBotToken());
  const { user } = await getOrCreateUser(
    {
      telegramId: BigInt(data.user.id),
      username: data.user.username ?? null,
      firstName: data.user.firstName ?? null,
      lastName: data.user.lastName ?? null,
      languageCode: data.user.languageCode ?? null,
      photoUrl: data.user.photoUrl ?? null,
    },
    { refCode: data.startParam ?? null, via: "miniapp", ip }
  );
  await recordAccessSignal(user.id, {
    ip,
    userAgent: req.headers.get("user-agent"),
    deviceId: typeof body.deviceId === "string" ? body.deviceId : null,
  });
  // Detection can suspend this account and its related accounts during the
  // signal write. Do not mint a session after that enforcement has fired.
  await requireActiveUser(user.id);
  await startUserSession(user.id);
  return json({ profile: await getProfile(user.id) });
});
