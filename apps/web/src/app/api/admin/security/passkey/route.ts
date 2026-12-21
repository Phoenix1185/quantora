import { headers } from "next/headers";
import { adminRoute } from "@/lib/adminGuard";
import { json, readJson } from "@/lib/http";
import { beginPasskeyRegistration, finishPasskeyRegistration, listAdminPasskeys, removeAdminPasskey } from "@quantora/core";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = adminRoute(null, async (a) => json({ configured: Boolean(process.env.WEBAUTHN_ORIGIN && process.env.WEBAUTHN_RP_ID), passkeys: await listAdminPasskeys(a.admin.id) }));

export const POST = adminRoute(null, async (a, req) => {
  const body = (await readJson(req)) as { action?: string; challengeId?: string; response?: unknown; name?: string; secondFactorCode?: string; id?: string };
  const h = await headers();
  if (body.action === "register-options") return json(await beginPasskeyRegistration(a.admin.id));
  if (body.action === "register" && typeof body.challengeId === "string" && body.response && typeof body.name === "string" && typeof body.secondFactorCode === "string") {
    await finishPasskeyRegistration(a.admin.id, body.challengeId, body.response as any, body.name, body.secondFactorCode, a.actor.ip);
    return json({ ok: true, passkeys: await listAdminPasskeys(a.admin.id) });
  }
  if (body.action === "remove" && typeof body.id === "string" && typeof body.secondFactorCode === "string") {
    await removeAdminPasskey(a.admin.id, body.id, body.secondFactorCode, a.actor.ip);
    return json({ ok: true, passkeys: await listAdminPasskeys(a.admin.id) });
  }
  void h;
  throw new Error("Invalid passkey request");
});
