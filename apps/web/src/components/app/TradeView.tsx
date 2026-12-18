"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { api, fmtDate } from "@/lib/client";
import type { AgentData, Candle } from "@/lib/types";
import { useApp } from "./appContext";
import { Disclaimer, IconBot, IconInfo, IconLock, SectionTitle, Skeleton, useToast } from "./ui";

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
  const upColor = "#35F2B3";
  const downColor = "#FF5D7A";
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="h-auto w-full select-none" role="img" aria-label="Simulated price chart">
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
          <text x={pad.l} y={h - 6} fill="#93A1BE" fontSize="10">
            {new Date(geo.bars[0].t).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
          </text>
          <text x={w - pad.r} y={h - 6} textAnchor="end" fill="#93A1BE" fontSize="10">
            {new Date(geo.bars[geo.bars.length - 1].t).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
          </text>
        </>
      ) : null}
      <text x={pad.l + 4} y={pad.t + 10} fill="#93A1BE" fontSize="10">
        {geo.hi.toLocaleString(undefined, { maximumFractionDigits: 2 })}
      </text>
      <text x={pad.l + 4} y={pad.t + geo.ih - 2} fill="#93A1BE" fontSize="10">
        {geo.lo.toLocaleString(undefined, { maximumFractionDigits: 2 })}
      </text>
    </svg>
  );
}

export function TradeView() {
  const { cfg } = useApp();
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
          <p className="eyebrow">Simulator</p>
          <h1 className="mt-1 text-2xl font-bold">Market view</h1>
          <p className="mt-2 text-sm text-muted">The market simulator is turned off right now.</p>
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
      <section className="card p-5">
        <div className="flex items-center justify-between">
          <p className="eyebrow">Simulated market</p>
          <span className="chip-gold">Demo data</span>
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
          <IconInfo size={12} /> {data?.chart.disclaimer ?? "Simulated data. Not real trading."}
        </p>
      </section>

      <section className="card p-5">
        <SectionTitle eyebrow="Agent portfolio" title="Paper trades" right={<span className="chip-violet">{data?.portfolio.totalTrades ?? 0} trades</span>} />
        <div className="grid grid-cols-3 gap-2">
          <div className="stat">
            <p className={`stat-value text-base ${pnl >= 0 ? "text-mint" : "text-danger"}`}>
              {pnl >= 0 ? "+" : ""}
              {pnl.toFixed(2)}
            </p>
            <p className="stat-label">Paper P&L</p>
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
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md bg-violet/15 text-[#c4b1ff]">
            <IconBot size={22} />
          </span>
          <div>
            <h2 className="font-semibold">{data?.agent.name ?? "Scout"} agent</h2>
            <p className="mt-1 text-sm text-muted">Your agent's market views are simulated to explore ideas. It never trades real funds and never touches your QUANT points.</p>
          </div>
        </div>
        <div className="mt-4 flex items-center gap-2 rounded-md border border-gold/20 bg-gold/[0.06] p-3 text-xs text-gold">
          <IconLock size={16} className="shrink-0" /> Live execution is disabled. Points are not a currency and can't be used for trading.
        </div>
      </section>

      <Disclaimer>{data?.portfolio.disclaimer ?? cfg.brand.disclaimer}</Disclaimer>
    </div>
  );
}
