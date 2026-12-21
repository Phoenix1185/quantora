"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { api, qpts, timeAgo } from "@/lib/client";
import { haptic } from "@/lib/telegram";
import type { FarmClaimRow, FarmView as FarmViewT } from "@/lib/types";
import { useApp, type TabId } from "./appContext";
import { Disclaimer, IconChevron, IconFriends, IconGift, IconInfo, IconTasks, SectionTitle, Skeleton, Spinner, useToast } from "./ui";

function newKey(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

function money(value: string | number, digits = 2): string {
  return Number(value || 0).toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

export function FarmView({ onGoTasks }: { onGoTasks: () => void }) {
  const { profile, go } = useApp();
  const toast = useToast();
  const [view, setView] = useState<FarmViewT | null>(null);
  const [history, setHistory] = useState<FarmClaimRow[]>([]);
  const [loadedAt, setLoadedAt] = useState(Date.now());
  const [now, setNow] = useState(Date.now());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await api<{ view: FarmViewT; history: FarmClaimRow[] }>("/api/me/farm");
      setView(r.view);
      setHistory(r.history);
      setLoadedAt(Date.now());
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load your farm");
    }
  }, []);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const liveProfit = useMemo(() => {
    if (!view) return "0";
    const elapsed = Math.max(0, now - loadedAt);
    const totalBalance = Number(view.usdt.profitBaseBalance || 0);
    const dailyRate = Number(view.usdt.dailyRate || 0);
    const prior = Number(view.usdt.liveAccruedProfit || 0);
    return (prior + totalBalance * dailyRate * elapsed / 86_400_000).toFixed(8);
  }, [view, now, loadedAt]);

  async function claimProfit() {
    if (!view || busy || Number(liveProfit) <= 0) return;
    setBusy(true);
    haptic("tap");
    try {
      const r = await api<{ amount: string }>("/api/me/farm/profit/claim", { body: { key: newKey() } });
      haptic("success");
      toast(`+$${money(r.amount, 6)} USDT profit claimed`, "success");
      await load();
    } catch (e) {
      haptic("error");
      toast(e instanceof Error ? e.message : "Profit claim failed", "error");
      await load();
    } finally {
      setBusy(false);
    }
  }

  if (!view) return <div className="space-y-4"><Skeleton className="h-72 w-full" /><Skeleton className="h-36 w-full" /></div>;
  if (error) return <div className="card p-6 text-center"><p className="text-sm text-danger">{error}</p><button className="btn-ghost mt-3" onClick={() => void load()}>Retry</button></div>;

  const blocked = Boolean(view.profitReason);
  const principal = Number(view.usdt.depositedPrincipal || 0);
  const totalUsdt = Number(view.usdt.totalBalance || 0);
  const liveIncrement = Math.max(0, Number(liveProfit) - Number(view.usdt.liveAccruedProfit || 0));
  const liveUsdtBalance = totalUsdt + liveIncrement;
  const settledUsdtBalance = Math.max(0, principal + Number(view.usdt.accruedProfit || 0) - Number(view.usdt.reservedProfit || 0));
  const withdrawableUsdt = settledUsdtBalance;
  const quantBalance = Number(profile.balances.total || 0) / 1000;
  const totalBalanceValue = liveUsdtBalance + quantBalance;
  const daily = Number(view.usdt.dailyRateAmount || 0);
  const hourly = Number(view.usdt.hourlyRate || 0);
  const monthly = Number(view.usdt.thirtyDayRateAmount || 0);
  const dailyRatePercent = (Number(view.usdt.dailyRate || 0) * 100).toFixed(4).replace(/0+$/, "").replace(/\.$/, "");

  return (
    <div className="space-y-5">
      <section className="card relative overflow-hidden p-5">
        <div className="pointer-events-none absolute -right-16 -top-16 h-56 w-56 rounded-full bg-mint/10 blur-3xl" aria-hidden />
        <div className="relative flex min-w-0 items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <p className="eyebrow">Total balance</p>
            <p className="mt-1 min-w-0 max-w-full break-words font-display text-[clamp(1.25rem,7vw,2.25rem)] font-extrabold leading-tight tabular-nums [overflow-wrap:anywhere]">${money(totalBalanceValue, 2)} <span className="align-top text-xs font-semibold text-muted">USD value</span></p>
            <p className="mt-2 break-words text-xs text-muted">QUANT ${money(quantBalance, 2)} + USDT ${money(liveUsdtBalance, 2)}</p>
            <p className="mt-1 break-words text-xs text-muted">USDT balance: ${money(withdrawableUsdt, 6)} · live profit remains unclaimed until you claim</p>
          </div>
          <span className="chip-violet shrink-0 px-2 text-[10px]">Lv {profile.agent.level}</span>
        </div>
        <div className="mt-4 grid grid-cols-1 gap-2 text-center text-[11px] min-[380px]:grid-cols-3">
          <div className="min-w-0 rounded-xl bg-white/[0.04] p-2"><p className="text-muted">Income / hr</p><p className="mt-1 min-w-0 break-words font-semibold [overflow-wrap:anywhere]">${money(hourly, 4)}</p></div>
          <div className="min-w-0 rounded-xl bg-white/[0.04] p-2"><p className="text-muted">Income / day</p><p className="mt-1 min-w-0 break-words font-semibold [overflow-wrap:anywhere]">${money(daily, 2)}</p></div>
          <div className="min-w-0 rounded-xl bg-white/[0.04] p-2"><p className="text-muted">Income / month</p><p className="mt-1 min-w-0 break-words font-semibold [overflow-wrap:anywhere]">${money(monthly, 2)}</p></div>
        </div>
      </section>

      <section className="card p-5" aria-label="Farm profit">
        <div className="flex items-start justify-between gap-3">
          <div><p className="eyebrow">Farm income</p><p className="mt-1 text-sm text-muted">Profit accrues from your total balance at {dailyRatePercent}% per day.</p></div>
          <span className="chip-mint">{dailyRatePercent}% / day</span>
        </div>
        <div className="mt-5 flex min-w-0 flex-wrap items-center gap-2">
          <p className={`min-w-0 max-w-full break-words font-display text-[clamp(1.5rem,8vw,2rem)] font-extrabold leading-tight tabular-nums [overflow-wrap:anywhere] ${blocked ? "opacity-40" : "text-mint animate-pop"}`}>${money(liveProfit, 8)}</p>
          <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-mint" aria-label="Live accrual" />
        </div>
        <p className="mt-1 text-xs text-muted">Unclaimed USDT profit · deposited principal and profit are withdrawable after manual approval</p>
        {view.profitReason ? <p className="mt-3 rounded-md bg-gold/10 p-3 text-xs text-gold"><IconInfo size={14} className="mr-1 inline" />{view.profitReason}</p> : null}
        <button className="btn-primary mt-5 w-full py-4 text-base" onClick={() => void claimProfit()} disabled={blocked || busy || Number(liveProfit) <= 0}>
          {busy ? <Spinner size={18} /> : null}{blocked ? "Profit claim unavailable" : Number(liveProfit) > 0 ? "Claim profit" : "Profit is accruing"}
        </button>
      </section>

      <section className="grid grid-cols-1 gap-3 min-[400px]:grid-cols-2">
        <div className="card min-w-0 p-4"><p className="text-xs text-muted">QUANT balance</p><p className="mt-1 min-w-0 break-words font-display text-[clamp(1.25rem,5.5vw,1.875rem)] font-bold [overflow-wrap:anywhere]">{qpts(profile.balances.total)} <span className="text-xs text-muted">QUANT</span></p><p className="mt-1 text-[11px] text-mint">${money(quantBalance, 2)} included in total</p><p className="mt-1 text-[11px] text-muted">Not withdrawable · daily gift: 0.05 QUANT</p></div>
        <div className="card min-w-0 p-4"><p className="text-xs text-muted">USDT balance</p><p className="mt-1 min-w-0 break-words font-display text-[clamp(1.25rem,5.5vw,1.875rem)] font-bold tabular-nums [overflow-wrap:anywhere]">${money(withdrawableUsdt, 4)}</p><p className="mt-1 text-[11px] text-muted">Settled principal + claimed profit</p></div>
      </section>

      <section><SectionTitle eyebrow="Shortcuts" title="Keep growing" /><div className="grid grid-cols-3 gap-2.5">{[
        { label: "Tasks", icon: <IconTasks size={22} />, tab: "tasks" as TabId, onClick: onGoTasks },
        { label: "Friends", icon: <IconFriends size={22} />, tab: "friends" as TabId, onClick: () => go("friends") },
        { label: "Gifts", icon: <IconGift size={22} />, tab: "gifts" as TabId, onClick: () => go("gifts") },
      ].map((a) => <button key={a.label} className="card-2 flex flex-col items-center gap-2 py-4 text-sm font-medium" onClick={a.onClick}><span className="text-mint">{a.icon}</span>{a.label}<IconChevron size={14} /></button>)}</div></section>

      <section><SectionTitle eyebrow="Ledger" title="Recent QUANT claims" />{history.length === 0 ? <p className="rounded-md border border-dashed border-white/10 p-5 text-center text-sm text-muted">Your first QUANT claim will show up here.</p> : <ul className="divide-y divide-white/[0.05] overflow-hidden rounded-md border border-white/[0.06] bg-surface/50">{history.map((h) => <li key={h.id} className="flex items-center justify-between px-4 py-3"><div><p className="text-sm font-medium">+{qpts(h.amount)} QUANT</p><p className="text-[11px] text-muted">{timeAgo(h.createdAt)}</p></div></li>)}</ul>}</section>
      <Disclaimer>QUANT is the in-app balance used for gifts and task rewards. USDT deposits and accrued profit remain in your USDT balance and can be withdrawn after manual approval.</Disclaimer>
    </div>
  );
}
