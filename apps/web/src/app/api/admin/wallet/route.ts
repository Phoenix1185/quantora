import { adminRoute } from "@/lib/adminGuard";
import { json, readJson } from "@/lib/http";
import { walletAdmin } from "@/lib/walletAdmin";
import type { AdminWalletStatus } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function check(state: string, detail: string, missingPrerequisites: string[] = []) {
  return { state, detail, missingPrerequisites };
}

function operationalChecks(config: Omit<AdminWalletStatus, "walletStatus">, walletStatus: NonNullable<AdminWalletStatus["walletStatus"]>) {
  const missingOverall: string[] = [];
  const custodyMissing: string[] = [];
  if (config.immutable.custodyProvider !== "self_hosted_hd") custodyMissing.push("self_hosted_hd custody provider");
  if (!config.immutable.rpcConfigured) custodyMissing.push("BEP20 RPC configuration");
  if (!walletStatus.masterPublicAddress) custodyMissing.push("master public address");
  if (!walletStatus.gasFundingPublicAddress) custodyMissing.push("derived gas-funding address");
  if (!walletStatus.treasuryAddress) custodyMissing.push("treasury address");
  missingOverall.push(...custodyMissing);

  const signingMissing: string[] = [];
  if (!walletStatus.limits.signingEnabled) signingMissing.push("SIGNING_ENABLED=true");
  if (!walletStatus.authorization.twoFactorConfigured) signingMissing.push("production 2FA/passkey verifier");
  const signing = check(signingMissing.length ? "BLOCKED" : "READY", signingMissing.length ? "Signing is enabled but protected execution remains blocked until authorization is configured." : "Controlled signing authorization is configured.", signingMissing);

  const sweepMissing: string[] = [];
  if (!walletStatus.limits.signingEnabled) sweepMissing.push("SIGNING_ENABLED=true");
  if (!walletStatus.authorization.twoFactorConfigured) sweepMissing.push("production 2FA/passkey verifier");
  if (!walletStatus.prerequisites.sweepLimitsConfigured) sweepMissing.push("non-zero sweep limits");
  if (!walletStatus.treasuryAddress) sweepMissing.push("treasury address");
  const sweep = check(sweepMissing.length ? "BLOCKED" : "READY", sweepMissing.length ? "Controlled sweeping is not executable until every safety prerequisite is configured." : "Controlled sweeping is ready for authorized operation.", sweepMissing);

  const gasMissing: string[] = [];
  if (!walletStatus.limits.enabled) gasMissing.push("GAS_FUNDING_ENABLED=true");
  if (!walletStatus.authorization.twoFactorConfigured) gasMissing.push("production 2FA/passkey verifier");
  if (!walletStatus.prerequisites.gasLimitsConfigured) gasMissing.push("non-zero gas-funding limits");
  const gasConfigured = gasMissing.length === 0;
  const gasFunding = { ...check(gasConfigured ? "CONFIGURED" : "BLOCKED", gasConfigured ? "Gas funding is configured with automatic gas estimation and capped top-ups." : "Gas funding configuration is incomplete.", gasMissing), address: walletStatus.gasFundingPublicAddress || null };

  const exportMissing = walletStatus.authorization.twoFactorConfigured ? [] : ["production 2FA/passkey verifier"];
  const masterExport = check(exportMissing.length ? "BLOCKED" : "READY", exportMissing.length ? "Encrypted export is enabled but requires explicit 2FA/passkey verification." : "Encrypted wallet export is protected by explicit 2FA/passkey verification.", exportMissing);
  const masterWalletStore = check("READY", "Encrypted master-wallet store opened successfully; private material is not returned.");
  const custody = check(custodyMissing.length ? "MISSING" : "READY", custodyMissing.length ? "Custody service is missing required connection or address configuration." : "Encrypted HD custody service is connected and reporting its derived addresses.", custodyMissing);

  return { custody, signing, sweep, gasFunding, masterWalletStore, masterExport, missingPrerequisites: [...new Set(missingOverall.concat(signingMissing, sweepMissing, gasMissing, exportMissing))] };
}

function walletUnavailable(error: unknown): Response {
  return new Response(JSON.stringify({ error: { code: "wallet_integration_unavailable", message: "The BEP20 USDT custody service is temporarily unavailable. Withdrawal reviews remain admin-managed; try again later or contact operations." } }), { status: 503, headers: { "content-type": "application/json" } });
}

export const GET = adminRoute("withdrawals.manage", async (admin) => {
  try {
    const config = await walletAdmin<Omit<AdminWalletStatus, "walletStatus">>("/admin/config", admin.actor);
    const walletStatus = await walletAdmin<AdminWalletStatus["walletStatus"]>("/admin/wallet-status", admin.actor);
    if (!walletStatus) throw new Error("Wallet status response was empty");
    return json({ ...config, ...operationalChecks(config, walletStatus), walletStatus });
  } catch (error) {
    return walletUnavailable(error);
  }
});

export const POST = adminRoute("withdrawals.manage", async (admin, req) => {
  const body = await readJson(req) as Record<string, unknown>;
  const action = typeof body.action === "string" ? body.action : "";
  try {
    if (action === "config") {
      const { action: _action, ...policy } = body;
      return json(await walletAdmin("/admin/config", admin.actor, { method: "PUT", body: JSON.stringify(policy) }));
    }
    if (action === "export") return json(await walletAdmin("/admin/master-wallet/export", admin.actor, { method: "POST", body: JSON.stringify({ confirmation: true }) }));
    if (action === "sweep-preview" || action === "sweep-execute") {
      const { action: _action, ...payload } = body;
      return json(await walletAdmin(`/admin/sweeps/${action === "sweep-preview" ? "preview" : "execute"}`, admin.actor, { method: "POST", body: JSON.stringify(payload) }));
    }
    if (action === "gas-plan" || action === "gas-execute") {
      const { action: _action, ...payload } = body;
      return json(await walletAdmin(`/admin/gas-funding/${action === "gas-plan" ? "plan" : "execute"}`, admin.actor, { method: "POST", body: JSON.stringify(payload) }));
    }
    if (action !== "verify") return new Response(JSON.stringify({ error: "Unsupported wallet action." }), { status: 400, headers: { "content-type": "application/json" } });
    const payload = { withdrawalId: body.withdrawalId, transactionHash: body.transactionHash, destination: body.destination, amountAtomic: body.amountAtomic, asset: "USDT", network: "BEP20" };
    return json(await walletAdmin("/admin/payouts/verify", admin.actor, { method: "POST", body: JSON.stringify(payload) }));
  } catch (error) {
    return walletUnavailable(error);
  }
});
