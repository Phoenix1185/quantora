import { adminRoute } from "@/lib/adminGuard";
import { json, readJson } from "@/lib/http";
import { walletAdmin } from "@/lib/walletAdmin";
import type { AdminWalletStatus } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function walletUnavailable(error: unknown): Response {
  return new Response(JSON.stringify({ error: { code: "wallet_integration_unavailable", message: "The BEP20 USDT custody service is temporarily unavailable. Withdrawal reviews remain admin-managed; try again later or contact operations." } }), { status: 503, headers: { "content-type": "application/json" } });
}

export const GET = adminRoute("withdrawals.manage", async (admin) => {
  try {
    const config = await walletAdmin<Omit<AdminWalletStatus, "walletStatus">>("/admin/config", admin.actor);
    const walletStatus = await walletAdmin<AdminWalletStatus["walletStatus"]>("/admin/wallet-status", admin.actor);
    return json({ ...config, walletStatus });
  } catch (error) {
    return walletUnavailable(error);
  }
});

export const POST = adminRoute("withdrawals.manage", async (admin, req) => {
  const body = await readJson(req) as Record<string, unknown>;
  if (body.action !== "verify") return new Response(JSON.stringify({ error: "Only transaction verification is available here; no transfer is initiated by this application." }), { status: 400, headers: { "content-type": "application/json" } });
  const payload = { withdrawalId: body.withdrawalId, transactionHash: body.transactionHash, destination: body.destination, amountAtomic: body.amountAtomic, asset: "USDT", network: "BEP20" };
  try {
    return json(await walletAdmin("/admin/payouts/verify", admin.actor, { method: "POST", body: JSON.stringify(payload) }));
  } catch (error) {
    return walletUnavailable(error);
  }
});
