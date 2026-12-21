import { prisma, timingSafeEqualStrings } from "@quantora/core";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Private wallet-boundary endpoint: reports enrollment, never secrets or factor codes. */
export async function GET(req: Request) {
  const expected = process.env.WALLET_INTERNAL_SECRET ?? process.env.ADMIN_CONFIG_SECRET ?? "";
  const supplied = req.headers.get("x-wallet-internal-secret") ?? "";
  if (!expected || !timingSafeEqualStrings(supplied, expected)) return new Response("Unauthorized", { status: 401 });

  const adminId = (req.headers.get("x-admin-actor") ?? "").trim();
  if (!adminId) return Response.json({ configured: false, reason: "missing_admin_actor" }, { status: 400 });

  const admin = await prisma.adminUser.findUnique({
    where: { id: adminId },
    select: { isActive: true, totpEnabled: true, passkeys: { select: { id: true }, take: 1 } },
  });
  if (!admin) return Response.json({ configured: false, reason: "admin_not_found" }, { status: 404 });

  return Response.json({
    configured: admin.isActive && (admin.totpEnabled || admin.passkeys.length > 0),
    methods: { totp: admin.totpEnabled, passkey: admin.passkeys.length > 0 },
  });
}
