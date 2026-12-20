"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { api, fmtDate, qpts } from "@/lib/client";
import type { AgentData, Candle } from "@/lib/types";
import { useApp } from "./appContext";
import { Disclaimer, IconBot, IconFarm, IconInfo, IconLock, IconTasks, SectionTitle, Skeleton, useToast } from "./ui";

const PERIODS = ["1H", "24H", "7D", "30D"] as const;

function CandleChart({ candles, up = true }: { candles: Candle[]; up?: boolean }) {
  const w = 640;
  const h = 220;
  const pad = { t: 10, r: 8, b: 22, l: 8 };
  const geo = useMemo(() => {
    if (!candles.length) return null;
    const hi = Math.max(...candles.map((c) => c.h));
    const lo = Math.min(...candles.map((c) => c.l));
    const span = hi - lo || 1;
    const iw = w - pad.l - pad.r;
    const ih = h - pad.t - pad.b;
    const cw = iw / candles.length;
    const y = (v: number) => pad.t + ih - ((v - lo) / span) * ih;
    const bars = candles.map((c, i) => {
      const x = pad.l + i * cw + cw / 2;
      const green = c.c >= c.o;
      const bodyTop = y(Math.max(c.o, c.c));
      const bodyH = Math.max(1.5, Math.abs(y(c.o) - y(c.c)));
      return { x, w: Math.max(1.5, cw * 0.58), green, top: y(c.h), bottom: y(c.l), bodyTop, bodyH, t: c.t, c: c.c, key: i };
    });
    return { y, hi, lo, bars, iw, ih };
  }, [candles]);

  if (!geo) return <div className="skeleton h-[220px] w-full" />;
  const upColor = "#C4FF3D";
  const downColor = "#FF5D7A";
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="h-auto w-full select-none" role="img" aria-label="Preview price chart">
      <defs>
        <linearGradient id="chartFill" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor={upColor} stopOpacity="0.18" />
          <stop offset="1" stopColor={upColor} stopOpacity="0" />
        </linearGradient>
      </defs>
      {[0.2, 0.4, 0.6, 0.8].map((f) => (
        <line key={f} x1={pad.l} x2={w - pad.r} y1={pad.t + geo.ih * f} y2={pad.t + geo.ih * f} stroke="rgba(255,255,255,0.05)" strokeDasharray="3 5" />
      ))}
      {geo.bars.map((b) => (
        <g key={b.key}>
          <line x1={b.x} x2={b.x} y1={b.top} y2={b.bottom} stroke={b.green ? upColor : downColor} strokeWidth="1.2" opacity="0.7" />
          <rect x={b.x - b.w / 2} y={b.bodyTop} width={b.w} height={b.bodyH} rx="1.2" fill={b.green ? upColor : downColor} opacity="0.9" />
        </g>
      ))}
      {geo.bars.length > 3 ? (
        <>
          <text x={pad.l} y={h - 6} fill="#A4B1D0" fontSize="10">
            {new Date(geo.bars[0].t).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
          </text>
          <text x={w - pad.r} y={h - 6} textAnchor="end" fill="#A4B1D0" fontSize="10">
            {new Date(geo.bars[geo.bars.length - 1].t).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
          </text>
        </>
      ) : null}
      <text x={pad.l + 4} y={pad.t + 10} fill="#A4B1D0" fontSize="10">
        {geo.hi.toLocaleString(undefined, { maximumFractionDigits: 2 })}
      </text>
      <text x={pad.l + 4} y={pad.t + geo.ih - 2} fill="#A4B1D0" fontSize="10">
        {geo.lo.toLocaleString(undefined, { maximumFractionDigits: 2 })}
      </text>
    </svg>
  );
}

export function TradeView() {
  const { cfg, profile, go } = useApp();
  const toast = useToast();
  const [data, setData] = useState<AgentData | null>(null);
  const [pair, setPair] = useState<string>("");
  const [period, setPeriod] = useState<string>("24H");
  const [loading, setLoading] = useState(true);

  const load = useCallback(async (p?: string, per?: string) => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (p) qs.set("pair", p);
      if (per) qs.set("period", per);
      const r = await api<AgentData>(`/api/me/agent?${qs}`);
      setData(r);
      if (r.enabled) {
        setPair(r.chart.pair);
        setPeriod(r.period);
      }
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not load market view", "error");
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void load();
  }, [load]);

  if (data && !data.enabled) {
    return (
      <div className="space-y-5">
        <div className="card p-5">
          <p className="eyebrow">Market preview</p>
          <h1 className="mt-1 text-2xl font-bold">Market view</h1>
          <p className="mt-2 text-sm text-muted">The market preview is turned off right now.</p>
        </div>
        <Disclaimer />
      </div>
    );
  }

  const change = data?.chart.changePct ?? 0;
  const up = change >= 0;
  const pnl = data?.portfolio.realizedPnl ?? 0;

  return (
    <div className="space-y-5">
      <section className="relative overflow-hidden rounded-[26px] border border-white/10 bg-gradient-to-br from-[#347dff] via-[#2864ec] to-[#2048b7] p-5 shadow-[0_18px_50px_-24px_rgba(37,99,235,0.8)]">
        <div className="pointer-events-none absolute -right-10 -top-16 h-56 w-56 rounded-full bg-white/10 blur-3xl" aria-hidden />
        <div className="relative flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-white/70">Total balance</p>
            <p className="mt-2 font-display text-4xl font-extrabold tabular-nums">{qpts(profile.balances.total)} <span className="text-base font-semibold">QUANT</span></p>
            <p className="mt-1 text-xs text-white/70">Wallet connection pending</p>
          </div>
          <span className="rounded-full border border-white/15 bg-white/15 px-3 py-1.5 text-[11px] font-bold uppercase tracking-wide text-white">● Preview</span>
        </div>
        <div className="relative mt-5 grid grid-cols-2 gap-2">
          <div className="rounded-2xl border border-white/10 bg-[#0b1a42]/35 p-3">
            <p className="text-[10px] uppercase tracking-wider text-white/65">Market activity</p>
            <p className="mt-1 text-lg font-bold tabular-nums">{data?.portfolio.totalTrades ?? "—"}</p>
          </div>
          <div className="rounded-2xl border border-white/10 bg-[#0b1a42]/35 p-3">
            <p className="text-[10px] uppercase tracking-wider text-white/65">Preview hit rate</p>
            <p className="mt-1 text-lg font-bold tabular-nums">{data ? `${data.portfolio.winRate}%` : "—"}</p>
          </div>
          <div className="rounded-2xl border border-white/10 bg-[#0b1a42]/35 p-3">
            <p className="text-[10px] uppercase tracking-wider text-white/65">Agent level</p>
            <p className="mt-1 text-lg font-bold">Lv {profile.agent.level} · {profile.agent.name}</p>
          </div>
          <div className="rounded-2xl border border-white/10 bg-[#0b1a42]/35 p-3">
            <p className="text-[10px] uppercase tracking-wider text-white/65">Trading mode</p>
            <p className="mt-1 text-lg font-bold">Preview only</p>
          </div>
        </div>
      </section>

      {cfg.features.farm || cfg.features.tasks ? (
        <div className={`grid gap-2.5 ${cfg.features.farm && cfg.features.tasks ? "grid-cols-2" : "grid-cols-1"}`}>
          {cfg.features.farm ? <button className="btn-primary rounded-2xl py-3.5" onClick={() => go("farm")}><IconFarm size={18} /> Claim rewards</button> : null}
          {cfg.features.tasks ? <button className="btn-ghost rounded-2xl py-3.5" onClick={() => go("tasks")}><IconTasks size={18} /> Earn from tasks</button> : null}
        </div>
      ) : null}

      <section className="card p-5">
        <div className="flex items-center justify-between">
          <p className="eyebrow">Preview market</p>
          <span className="chip-gold">Market preview</span>
        </div>
        <div className="mt-3 flex items-end justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold">{data?.chart.pair ?? "—"}</h1>
            <p className="font-display text-3xl font-extrabold tabular-nums">
              {data ? data.chart.last.toLocaleString(undefined, { maximumFractionDigits: 2 }) : "—"}
            </p>
          </div>
          <span className={`font-display text-lg font-bold tabular-nums ${up ? "text-mint" : "text-danger"}`}>
            {up ? "+" : ""}
            {change.toFixed(2)}%
          </span>
        </div>

        <div className="mt-3 -mx-1 flex gap-1 overflow-x-auto pb-1">
          {(data?.pairs ?? []).map((p) => (
            <button key={p} className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold ${pair === p ? "bg-mint text-ink" : "bg-white/[0.05] text-muted"}`} onClick={() => void load(p, period)} aria-pressed={pair === p}>
              {p}
            </button>
          ))}
        </div>

        <div className="mt-2 flex gap-1">
          {PERIODS.map((p) => (
            <button key={p} className={`flex-1 rounded-md px-2 py-1.5 text-xs font-semibold ${period === p ? "bg-white/10 text-text" : "text-muted"}`} onClick={() => void load(pair, p)} aria-pressed={period === p}>
              {p}
            </button>
          ))}
        </div>

        <div className={`mt-3 transition-opacity ${loading ? "opacity-50" : ""}`}>
          <CandleChart candles={data?.chart.candles ?? []} up={up} />
        </div>
        <p className="mt-2 flex items-center gap-1.5 text-[11px] text-muted">
          <IconInfo size={12} /> {data?.chart.disclaimer ?? "Preview data. Not real trading."}
        </p>
      </section>

      <section className="card p-5">
        <SectionTitle eyebrow="Agent portfolio" title="Preview activity" right={<span className="chip-violet">{data?.portfolio.totalTrades ?? 0} trades</span>} />
        <div className="grid grid-cols-3 gap-2">
          <div className="stat">
            <p className={`stat-value text-base ${pnl >= 0 ? "text-mint" : "text-danger"}`}>
              {pnl >= 0 ? "+" : ""}
              {pnl.toFixed(2)}
            </p>
            <p className="stat-label">Preview P&amp;L · index units</p>
          </div>
          <div className="stat">
            <p className="stat-value text-base">{data?.portfolio.winRate ?? 0}%</p>
            <p className="stat-label">Win rate</p>
          </div>
          <div className="stat">
            <p className="stat-value text-base">Lv {data?.agent.level ?? 1}</p>
            <p className="stat-label">{data?.agent.name ?? "Scout"} agent</p>
          </div>
        </div>
        <ul className="mt-3 divide-y divide-white/[0.05] overflow-hidden rounded-md border border-white/[0.06]">
          {(data?.portfolio.orders ?? []).map((o) => (
            <li key={o.id} className="flex items-center justify-between px-4 py-3">
              <div>
                <p className="text-sm font-medium">
                  <span className={o.side === "BUY" ? "text-mint" : "text-danger"}>{o.side}</span> {o.pair}
                </p>
                <p className="text-[11px] text-muted">
                  {o.amount} @ {o.entry.toLocaleString(undefined, { maximumFractionDigits: 2 })} · {fmtDate(o.openedAt, false)}
                </p>
              </div>
              <span className={`text-sm font-semibold tabular-nums ${o.pnl >= 0 ? "text-mint" : "text-danger"}`}>
                {o.pnl >= 0 ? "+" : ""}
                {o.pnl.toFixed(2)}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section className="card p-5">
        <div className="flex items-start gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md bg-violet/15 text-[#b9d4ff]">
            <IconBot size={22} />
          </span>
          <div>
            <h2 className="font-semibold">{data?.agent.name ?? "Scout"} agent</h2>
            <p className="mt-1 text-sm text-muted">Your agent's market views are preview to explore ideas. It never trades real funds and never touches your QUANT rewards.</p>
          </div>
        </div>
        <div className="mt-4 flex items-center gap-2 rounded-md border border-gold/20 bg-gold/[0.06] p-3 text-xs text-gold">
          <IconLock size={16} className="shrink-0" /> This is a market preview. Rewards are not funds and cannot be used for trading or withdrawal.
        </div>
      </section>

      <Disclaimer>{data?.portfolio.disclaimer ?? cfg.brand.disclaimer}</Disclaimer>
    </div>
  );
}
