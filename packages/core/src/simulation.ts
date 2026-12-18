/**
 * Deterministic simulation data for the Trade screen.
 * Everything produced here is SIMULATED demo data. It is never connected to an
 * exchange, and every response is labelled as such.
 */
export const SIMULATION_DISCLAIMER =
  "Simulated demo data. This is not real trading, not an investment product and not a promise of earnings.";

export const AGENT_TIERS = [
  { level: 1, name: "Scout", min: 0n },
  { level: 2, name: "Analyst", min: 1_000n },
  { level: 3, name: "Strategist", min: 5_000n },
  { level: 4, name: "Operator", min: 25_000n },
  { level: 5, name: "Oracle", min: 100_000n },
] as const;

export interface AgentProfile {
  level: number;
  name: string;
  nextLevel: number | null;
  nextThreshold: bigint | null;
  progressToNext: number;
  activeBots: number;
  status: "ACTIVE" | "SIMULATED";
}

export function agentProfile(lifetimePoints: bigint): AgentProfile {
  let idx = 0;
  for (let i = 0; i < AGENT_TIERS.length; i++) {
    if (lifetimePoints >= AGENT_TIERS[i].min) idx = i;
  }
  const tier = AGENT_TIERS[idx];
  const next = AGENT_TIERS[idx + 1] ?? null;
  const progress = next
    ? Number(((lifetimePoints - tier.min) * 1000n) / (next.min - tier.min)) / 10
    : 100;
  return {
    level: tier.level,
    name: tier.name,
    nextLevel: next ? next.level : null,
    nextThreshold: next ? next.min : null,
    progressToNext: Math.max(0, Math.min(100, progress)),
    activeBots: Math.min(5, tier.level),
    status: "SIMULATED",
  };
}

// --- PRNG ---------------------------------------------------------------
function hashSeed(str: string): number {
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  return h >>> 0;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type ChartPeriod = "1H" | "24H" | "7D" | "30D";
export const CHART_PERIODS: ChartPeriod[] = ["1H", "24H", "7D", "30D"];

const PERIOD_SPEC: Record<ChartPeriod, { points: number; stepMs: number }> = {
  "1H": { points: 24, stepMs: 2.5 * 60_000 },
  "24H": { points: 48, stepMs: 30 * 60_000 },
  "7D": { points: 56, stepMs: 3 * 3_600_000 },
  "30D": { points: 60, stepMs: 12 * 3_600_000 },
};

const BASE_PRICE: Record<string, number> = {
  "BTC/USDT": 96_000,
  "ETH/USDT": 3_400,
  "SOL/USDT": 190,
  "BNB/USDT": 610,
  "TON/USDT": 5.4,
  "XRP/USDT": 1.9,
  "DOGE/USDT": 0.17,
  "ADA/USDT": 0.62,
};

export interface Candle {
  t: number;
  o: number;
  h: number;
  l: number;
  c: number;
}

export interface PriceSeries {
  pair: string;
  period: ChartPeriod;
  candles: Candle[];
  last: number;
  changePct: number;
  high: number;
  low: number;
  volume: number;
  simulated: true;
  disclaimer: string;
  updatedAt: string;
}

export function priceSeries(pair: string, period: ChartPeriod, now: Date = new Date()): PriceSeries {
  const spec = PERIOD_SPEC[period];
  const slot = Math.floor(now.getTime() / spec.stepMs);
  const seed = hashSeed(`${pair}|${period}|${slot}`);
  const rand = mulberry32(seed);
  const base = BASE_PRICE[pair] ?? 100;
  const vol = 0.004 + rand() * 0.01;
  let price = base * (0.97 + rand() * 0.06);
  const candles: Candle[] = [];
  for (let i = spec.points - 1; i >= 0; i--) {
    const drift = (rand() - 0.5) * vol;
    const o = price;
    const c = Math.max(0.0001, o * (1 + drift));
    const hi = Math.max(o, c) * (1 + rand() * vol * 0.6);
    const lo = Math.min(o, c) * (1 - rand() * vol * 0.6);
    candles.push({ t: (slot - i) * spec.stepMs, o, h: hi, l: lo, c });
    price = c;
  }
  const first = candles[0].o;
  const last = candles[candles.length - 1].c;
  const highs = candles.map((c) => c.h);
  const lows = candles.map((c) => c.l);
  return {
    pair,
    period,
    candles,
    last,
    changePct: ((last - first) / first) * 100,
    high: Math.max(...highs),
    low: Math.min(...lows),
    volume: Math.round(rand() * 9_000_000) + 100_000,
    simulated: true,
    disclaimer: SIMULATION_DISCLAIMER,
    updatedAt: new Date(slot * spec.stepMs).toISOString(),
  };
}

export interface SimulatedOrder {
  id: string;
  pair: string;
  side: "BUY" | "SELL";
  amount: number;
  entry: number;
  pnl: number;
  status: "FILLED" | "CLOSED";
  openedAt: string;
}

export interface SimulatedPortfolio {
  orders: SimulatedOrder[];
  realizedPnl: number;
  winRate: number;
  totalTrades: number;
  simulated: true;
  disclaimer: string;
}

export function simulatedPortfolio(userId: string, pairs: string[], now: Date = new Date()): SimulatedPortfolio {
  const daySlot = Math.floor(now.getTime() / (6 * 3_600_000));
  const rand = mulberry32(hashSeed(`${userId}|${daySlot}`));
  const count = 4 + Math.floor(rand() * 4);
  const orders: SimulatedOrder[] = [];
  let wins = 0;
  let realized = 0;
  for (let i = 0; i < count; i++) {
    const pair = pairs[i % pairs.length] ?? "BTC/USDT";
    const side: "BUY" | "SELL" = rand() > 0.5 ? "BUY" : "SELL";
    const entry = (BASE_PRICE[pair] ?? 100) * (0.98 + rand() * 0.04);
    const pnl = (rand() - 0.5) * entry * 0.0015;
    if (pnl > 0) wins++;
    realized += pnl;
    orders.push({
      id: `sim-${i + 1}`,
      pair,
      side,
      amount: Math.round((0.01 + rand() * 0.5) * 10_000) / 10_000,
      entry: Math.round(entry * 100) / 100,
      pnl: Math.round(pnl * 100) / 100,
      status: "CLOSED",
      openedAt: new Date(now.getTime() - (i + 1) * 37 * 60_000).toISOString(),
    });
  }
  return {
    orders,
    realizedPnl: Math.round(realized * 100) / 100,
    winRate: Math.round((wins / count) * 1000) / 10,
    totalTrades: count,
    simulated: true,
    disclaimer: SIMULATION_DISCLAIMER,
  };
}

export function defaultPairs(): string[] {
  return ["BTC/USDT", "ETH/USDT", "SOL/USDT", "BNB/USDT", "TON/USDT"];
}

export function isChartPeriod(p: string): p is ChartPeriod {
  return (CHART_PERIODS as string[]).includes(p);
}
