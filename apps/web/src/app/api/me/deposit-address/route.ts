import { badRequest, requireRealMoneyEnabled } from "@quantora/core";
import { json, userRoute } from "@/lib/http";
import { walletInternal } from "@/lib/walletInternal";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = userRoute(async (userId) => {
  requireRealMoneyEnabled();
  if (!userId) throw badRequest("User session is required.");
  const result = await walletInternal<{ addressReference: string; address: string; asset: string; network: string; derivationIndex: number }>("/v1/deposit-addresses", {
    userReference: userId,
    asset: "USDT",
    network: "BEP20",
    idempotencyKey: `deposit-address:${userId}:USDT:BEP20`,
  });
  return json(result);
});
