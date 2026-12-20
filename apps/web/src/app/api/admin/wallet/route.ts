import { adminRoute } from "@/lib/adminGuard";
import { json, readJson } from "@/lib/http";
import { walletAdmin } from "@/lib/walletAdmin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function walletUnavailable(error: unknown): Response {
  const message = error instanceof Error ? error.message : "The separate wallet service is unavailable.";
  return new Response(JSON.stringify({ error: { code: "wallet_integration_unavailable", message: `Wallet custody is not connected: ${message}` } }), { status: 503, headers: { "content-type": "application/json" } });
}

export const GET = adminRoute("withdrawals.manage", async (admin) => {
  try {
    return json(await walletAdmin<{ policy: unknown; immutable: unknown }>("/admin/config", admin.actor));
  } catch (error) {
    return walletUnavailable(error);
  }
});

export const POST = adminRoute("withdrawals.manage", async (admin, req) => {
  const body = await readJson(req) as Record<string, unknown>;
  if (body.action !== "verify") return new Response(JSON.stringify({ error: "Only verification is available; wallet broadcasting is disabled." }), { status: 400, headers: { "content-type": "application/json" } });
  const payload = { withdrawalId: body.withdrawalId, transactionHash: body.transactionHash, destination: body.destination, amountAtomic: body.amountAtomic, asset: "USDT", network: "BEP20" };
  try {
    return json(await walletAdmin("/admin/payouts/verify", admin.actor, { method: "POST", body: JSON.stringify(payload) }));
  } catch (error) {
    return walletUnavailable(error);
  }
});
