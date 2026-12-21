/** Wire types: all points are decimal strings, all dates ISO strings (BigInt-safe JSON). */
export type Pts = string;

export interface AgentProfile {
  level: number;
  name: string;
  nextLevel: number | null;
  nextThreshold: Pts | null;
  progressToNext: number;
  activeBots: number;
  status: "ACTIVE" | "PREVIEW";
}

export interface Profile {
  id: string;
  telegramId: string;
  username: string | null;
  firstName: string | null;
  displayName: string;
  photoUrl: string | null;
  status: "ACTIVE" | "RESTRICTED" | "SUSPENDED";
  statusReason: string | null;
  referralCode: string;
  referralLink: string;
  referralCount: number;
  balances: { main: Pts; frozen: Pts; total: Pts };
  lifetimeEarned: Pts;
  agent: AgentProfile;
  createdAt: string;
  botUsername: string;
}

export interface AppConfigPublic {
  brand: { name: string; product: string; tagline: string; botUsername: string; disclaimer: string };
  features: { farm: boolean; tasks: boolean; friends: boolean; gifts: boolean; trade: boolean };
  maintenance: { enabled: boolean; message: string };
  botConfigured: boolean;
  money: { mode: "points-only"; walletServiceConnected: false; liveTradingConnected: false; message: string };
}

export interface FarmView {
  enabled: boolean;
  paused: boolean;
  pausedReason: string | null;
  ratePointsPerHour: number;
  accruedAt: string;
  lastClaimAt: string | null;
  nextClaimAt: string | null;
  cooldownMs: number;
  unclaimedPoints: Pts;
  capped: boolean;
  totalClaimed: Pts;
  claimCount: number;
  claimedToday: Pts;
  dailyCapPoints: number;
  dailyCapRemaining: Pts;
  minClaimPoints: number;
  maxAccrualHours: number;
  canClaim: boolean;
  reason: string | null;
  profitReason: string | null;
  requiresCompulsoryTasks: boolean;
  compulsory: { required: number; completed: number; allDone: boolean } | null;
  userStatus: string;
  usdt: {
    totalBalance: string;
    availableWithdrawableBalance: string;
    depositedPrincipal: string;
    accruedProfit: string;
    availableProfit: string;
    reservedProfit: string;
    liveAccruedProfit: string;
    profitBaseBalance: string;
    dailyRate: string;
    hourlyRate: string;
    dailyRateAmount: string;
    thirtyDayRateAmount: string;
    profitAccruedAt: string;
  };
}

export interface FarmClaimRow {
  id: string;
  amount: Pts;
  rateMilliPerHour: Pts;
  createdAt: string;
}

export interface ClaimResult {
  id: string;
  amount: Pts;
  balance: Pts;
  totalClaimed: Pts;
  createdAt: string;
  idempotent: boolean;
}

export type TaskStatus = "SUBMITTED" | "UNDER_REVIEW" | "APPROVED" | "REJECTED" | "RESUBMISSION_REQUESTED" | "EXPIRED";
export type Verification = "AUTO_CHANNEL" | "VISIT_LINK" | "PROOF" | "MANUAL";

export interface UserTask {
  id: string;
  title: string;
  description: string;
  instructions: string | null;
  category: string;
  verification: Verification;
  verificationLabel: string;
  destinationUrl: string | null;
  chatLabel: string | null;
  reward: Pts;
  totalSlots: number | null;
  approvedCount: number;
  slotsLeft: number | null;
  perUserLimit: number;
  attempts: number;
  approvedByUser: number;
  pending: boolean;
  lastStatus: TaskStatus | null;
  canSubmit: boolean;
  lockedReason: string | null;
  isCompulsory: boolean;
  endsAt: string | null;
  progressPct: number;
}

export interface MySubmission {
  id: string;
  status: TaskStatus;
  attempt: number;
  reviewNote: string | null;
  createdAt: string;
  task: { id: string; title: string; reward: Pts; category: string; verification: Verification; isCompulsory: boolean };
}

export interface GiftList {
  enabled: boolean;
  welcome: { points: Pts; claimedAt: string | null };
  daily: {
    id: string;
    title: string;
    description: string | null;
    points: Pts;
    claimedToday: boolean;
    nextAt: string;
    requiresCompulsoryTasks: boolean;
    compulsoryDone: boolean;
    canClaim: boolean;
    reason: string | null;
  } | null;
  promos: { id: string; title: string; description: string | null; points: Pts; endsAt: string | null; claimed: boolean }[];
  campaigns: { id: string; title: string; description: string | null; points: Pts; endsAt: string | null; claimedCount: number; perUserLimit: number; canClaim: boolean; reason: string | null }[];
  disclaimer: string;
}

export interface ReferralSummary {
  referralCode: string;
  referralLink: string;
  directCount: number;
  qualifiedCount: number;
  pointsEarned: Pts;
  levels: { level: number; points: number; count: number; qualified: number }[];
  recent: { id: string; level: number; name: string; username: string | null; photoUrl: string | null; qualified: boolean; points: Pts; rewardedAt: string | null; createdAt: string }[];
  disclaimer: string;
  enabled: boolean;
}

export interface ReferralTree {
  level: number;
  members: { id: string; name: string; username: string | null; joinedAt: string; qualified: boolean; points: Pts }[];
}

export interface HistoryEntry {
  id: string;
  kind: string;
  delta: Pts;
  balanceAfter: Pts;
  memo: string | null;
  createdAt: string;
}

export interface Candle {
  t: number;
  o: number;
  h: number;
  l: number;
  c: number;
}

export interface AgentData {
  enabled: boolean;
  pairs: string[];
  period: string;
  chart: { pair: string; period: string; candles: Candle[]; last: number; changePct: number; high: number; low: number; volume: number; preview: true; disclaimer: string };
  portfolio: { orders: { id: string; pair: string; side: "BUY" | "SELL"; amount: number; entry: number; pnl: number; status: string; openedAt: string }[]; realizedPnl: number; winRate: number; totalTrades: number; preview: true; disclaimer: string };
  agent: AgentProfile;
}

export interface SupportMessage {
  id: string;
  body: string;
  fromUser: boolean;
  createdAt: string;
  adminId: string | null;
}

export interface SupportTicket {
  id: string;
  subject: string;
  status: string;
  messages: SupportMessage[];
}


export interface UsdtBalance {
  depositedBalance: string;
  profitBalance: string;
  reservedProfitBalance: string;
  availableProfitBalance: string;
  availableWithdrawableBalance: string;
}

export interface UsdtWithdrawal {
  id: string;
  amount: string;
  destination: string;
  network: string;
  status: "PENDING" | "APPROVED" | "SENT" | "REJECTED";
  txHash: string | null;
  requestedAt: string;
  createdAt: string;
}

export type WalletOperationalState = "READY" | "CONFIGURED" | "MISSING" | "DISABLED" | "BLOCKED" | "UNAVAILABLE" | "UNKNOWN" | string;

export interface WalletOperationalCheck {
  state: WalletOperationalState;
  detail: string;
  missingPrerequisites: string[];
  walletStatus?: {
    masterPublicAddress: string; gasFundingPublicAddress: string; gasFundingDerivationPath: string; bnbBalanceWei: string | null; treasuryAddress: string | null; lastUpdatedAt: string;
    limits: { enabled: boolean; autoApproval: boolean; signingEnabled: boolean; minTargetWei: string; maxTopupWei: string; dailyLimitWei: string };
    authorization: { adminConfigConfigured: boolean; twoFactorConfigured: boolean };
    prerequisites: { sweepLimitsConfigured: boolean; gasLimitsConfigured: boolean; bnbAvailable: boolean };
    deposits: { addressCount: number; userCount: number; confirmedDepositEventCount: number; confirmedUsdtAtomic: string; onChainUsdtAggregate: string | null; onChainUsdtAggregateNote: string };
    gasFundingHistory: Array<{ requestReference: string; targetAddress: string; topUpWei: string; status: string; createdAt: string }>;
    sweepHistory: Array<{ jobReference: string; amountAtomic: string; status: string; createdAt: string }>;
  };
}

export interface AdminWalletStatus {
  policy: {
    minWithdrawalAtomic: string;
    maxWithdrawalAtomic: string;
    dailyWithdrawalLimitAtomic: string;
    withdrawalFeeAtomic: string;
    confirmationBep20: number;
    withdrawalCooldownSeconds: number;
    hotWalletLimitAtomic: string;
    depositsEnabled: boolean;
    withdrawalsEnabled: boolean;
    requireManualApproval: boolean;
    fraudHoldEnabled: boolean;
  };
  immutable: {
    network: string;
    asset: string;
    rpcConfigured: boolean;
    custodyProvider: string;
  };
  custody: WalletOperationalCheck;
  signing: WalletOperationalCheck;
  sweep: WalletOperationalCheck;
  gasFunding: WalletOperationalCheck & { address: string | null };
  masterExport: WalletOperationalCheck;
  masterWalletStore: WalletOperationalCheck;
  missingPrerequisites: string[];  walletStatus?: {
    masterPublicAddress: string; gasFundingPublicAddress: string; gasFundingDerivationPath: string; bnbBalanceWei: string | null; treasuryAddress: string | null; lastUpdatedAt: string;
    limits: { enabled: boolean; autoApproval: boolean; signingEnabled: boolean; minTargetWei: string; maxTopupWei: string; dailyLimitWei: string };
    authorization: { adminConfigConfigured: boolean; twoFactorConfigured: boolean };
    prerequisites: { sweepLimitsConfigured: boolean; gasLimitsConfigured: boolean; bnbAvailable: boolean };
    deposits: { addressCount: number; userCount: number; confirmedDepositEventCount: number; confirmedUsdtAtomic: string; onChainUsdtAggregate: string | null; onChainUsdtAggregateNote: string };
    gasFundingHistory: Array<{ requestReference: string; targetAddress: string; topUpWei: string; status: string; createdAt: string }>;
    sweepHistory: Array<{ jobReference: string; amountAtomic: string; status: string; createdAt: string }>;
  };
}
