import { defaultPairs, isChartPeriod, priceSeries, simulatedPortfolio, getConfig, agentProfile, lifetimeEarned } from "@quantora/core";
import { badRequest } from "@quantora/core";
import { json, userRoute } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Simulated market views. Deterministic per user + 6h slot; never touches points. */
export const GET = userRoute(async (userId, req) => {
  const cfg = await getConfig();
  if (!cfg.trading.enabled || !cfg.features.trade) return json({ enabled: false });
  const pairs = cfg.trading.pairs.length ? cfg.trading.pairs : defaultPairs();
  const url = new URL(req.url);
  const periodParam = url.searchParams.get("period") ?? "24H";
  const period = isChartPeriod(periodParam) ? periodParam : "24H";
  const pairParam = url.searchParams.get("pair");
  if (pairParam && !pairs.includes(pairParam)) throw badRequest("Unknown market pair.");
  const pair = pairParam ?? pairs[0]!;
  const earned = await lifetimeEarned(userId);
  return json({
    enabled: true,
    pairs,
    period,
    chart: priceSeries(pair, period),
    portfolio: simulatedPortfolio(userId, pairs),
    agent: agentProfile(earned),
  });
}, { limit: 90 });
