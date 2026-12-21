import { beginTotp, enableTotp } from "@quantora/core";
import { adminRoute } from "@/lib/adminGuard";
import { json, readJson } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = adminRoute(null, async (a) => {
  const { prisma } = await import("@quantora/core");
  const row = await prisma.adminUser.findUniqueOrThrow({ where: { id: a.admin.id }, select: { totpEnabled: true, totpSecretEncrypted: true, recoveryCodesHash: true } });
  return json({ enabled: row.totpEnabled, hasSecret: Boolean(row.totpSecretEncrypted), recoveryCodesRemaining: Array.isArray(row.recoveryCodesHash) ? row.recoveryCodesHash.length : 0 });
});

export const POST = adminRoute(null, async (a, req) => {
  const body = (await readJson(req)) as { action?: string; code?: string };
  if (body.action === "begin") return json(await beginTotp(a.admin.id, a.admin.email));
  if (body.action === "enable" && typeof body.code === "string") { await enableTotp(a.admin.id, body.code); return json({ ok: true }); }
  throw new Error("Invalid 2FA request");
});
