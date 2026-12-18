import { BRAND, getConfig, getBotToken } from "@quantora/core";
import { json } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Public, non-sensitive app configuration for the Mini App shell. */
export async function GET() {
  const cfg = await getConfig();
  return json({
    brand: { name: BRAND.name, product: BRAND.product, tagline: BRAND.tagline, botUsername: (process.env.BOT_USERNAME || BRAND.handle).replace(/^@/, ""), disclaimer: BRAND.disclaimer },
    features: cfg.features,
    maintenance: cfg.maintenance,
    botConfigured: !!getBotToken(),
    money: {
      mode: "points-only" as const,
      walletServiceConnected: false,
      liveTradingConnected: false,
      message: "Wallet and live-trading services are not connected. QUANT points have no cash value.",
    },
  });
}
