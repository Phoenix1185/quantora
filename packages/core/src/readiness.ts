import { AppError } from "./errors";

/** Real-money mode is opt-in; every other value, including a missing value, is closed. */
export function isRealMoneyEnabled(): boolean {
  return process.env.REAL_MONEY_ENABLED === "true";
}

/** Use at the boundary immediately before any real-money read or mutation. */
export function requireRealMoneyEnabled(): void {
  if (!isRealMoneyEnabled()) throw new AppError(503, "real_money_disabled", "Real-money features are currently disabled.");
}

export type ReadinessState = "ready" | "not_configured" | "blocked";

export interface ReadinessCheck {
  key: string;
  area: "mode" | "wallet" | "trading" | "accounting" | "operations" | "compliance";
  label: string;
  state: ReadinessState;
  detail: string;
  required: boolean;
}

/**
 * The repository currently ships as a points-only product. This checklist is
 * deliberately server-side and conservative: configuration alone can never
 * make the app claim that deposits, payouts, or live trading are available.
 */
export function getProductionReadiness(): {
  mode: "points-only" | "real-money-requested";
  canEnableRealMoney: false;
  checks: ReadinessCheck[];
} {
  const requested = isRealMoneyEnabled();
  const has = (name: string) => Boolean(process.env[name]?.trim());

  const checks: ReadinessCheck[] = [
    {
      key: "mode",
      area: "mode",
      label: "Real-money mode",
      state: requested ? "blocked" : "ready",
      detail: requested ? "Activation is refused by the safety gate until every required check passes." : "The app is running in the safe points-only mode.",
      required: true,
    },
    {
      key: "wallet-service",
      area: "wallet",
      label: "Isolated wallet service",
      state: has("WALLET_SERVICE_URL") && has("WALLET_SERVICE_WEBHOOK_SECRET") ? "not_configured" : "blocked",
      detail: "No wallet provider, address allocation, chain indexer, webhook signature, or custody boundary is wired into this repository.",
      required: true,
    },
    {
      key: "chain-support",
      area: "wallet",
      label: "Supported-chain deposit verification",
      state: "blocked",
      detail: "Token contracts, confirmation thresholds, reorg handling, replay protection, and idempotent deposit crediting are not implemented.",
      required: true,
    },
    {
      key: "payouts",
      area: "wallet",
      label: "Withdrawal approval and payout rail",
      state: "blocked",
      detail: "There is no withdrawal reservation, risk queue, dual approval, signer, transaction broadcast, or hash reconciliation flow.",
      required: true,
    },
    {
      key: "trading-provider",
      area: "trading",
      label: "Live exchange or broker execution",
      state: has("TRADING_PROVIDER") && has("TRADING_API_SECRET_REF") ? "not_configured" : "blocked",
      detail: "The current Trade tab is explicitly preview; it has no live market-data or order/fill provider integration.",
      required: true,
    },
    {
      key: "asset-ledger",
      area: "accounting",
      label: "USDT asset-aware ledger",
      state: "blocked",
      detail: "The existing append-only ledger is points-denominated and has no asset, network, treasury-liability, fee, or reconciliation model.",
      required: true,
    },
    {
      key: "risk-controls",
      area: "operations",
      label: "Risk, freezes, and emergency controls",
      state: "blocked",
      detail: "Account restrictions exist for points operations, but financial risk bands, payout locks, incident controls, and treasury limits are not implemented.",
      required: true,
    },
    {
      key: "compliance",
      area: "compliance",
      label: "Legal, AML/KYC, sanctions, and privacy review",
      state: "blocked",
      detail: "A qualified local review and documented launch approval are required before handling customer funds or operating a multi-level compensation plan.",
      required: true,
    },
    {
      key: "security-review",
      area: "compliance",
      label: "Independent custody and application security review",
      state: "blocked",
      detail: "No independent security assessment, key-recovery plan, restore test, or production incident runbook is recorded.",
      required: true,
    },
  ];

  return {
    mode: requested ? "real-money-requested" : "points-only",
    canEnableRealMoney: false,
    checks,
  };
}
