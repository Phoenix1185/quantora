"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { api, pts, timeAgo } from "@/lib/client";
import { haptic } from "@/lib/telegram";
import type { ClaimResult, FarmClaimRow, FarmView as FarmViewT } from "@/lib/types";
import { useApp, type TabId } from "./appContext";
import { Disclaimer, fmtDuration, IconChevron, IconClock, IconFarm, IconFriends, IconGift, IconLock, IconTasks, Progress, SectionTitle, Skeleton, Spinner, useCountdown, useToast } from "./ui";

function newKey(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

export function FarmView({ onGoTasks }: { onGoTasks: () => void }) {
  const { profile, refresh, setMainBalance, go } = useApp();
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

  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const live = useMemo(() => {
    if (!view) return { milli: 0, display: "0.00" };
    const elapsed = Math.max(0, now - loadedAt);
    const base = Number(view.unclaimedPoints) * 1000;
    const added = view.paused || !view.enabled ? 0 : (view.ratePointsPerHour * 1000 * elapsed) / 3_600_000;
    const maxMilli = view.ratePointsPerHour * 1000 * view.maxAccrualHours;
    const milli = Math.min(maxMilli, Math.max(base, 0) + added);
    return { milli, display: (milli / 1000).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) };
  }, [view, now, loadedAt]);

  const waitMs = useCountdown(view?.canClaim ? null : view?.nextClaimAt ?? null);
  const blocked = !!view && (!view.enabled || view.paused || view.userStatus !== "ACTIVE");
  const needTasks = !!view?.compulsory && !view.compulsory.allDone;
  const canPress = !!view && !blocked && !needTasks && !busy && (view.canClaim || waitMs === 0) && Math.floor(live.milli / 1000) >= view.minClaimPoints;

  async function claim() {
    if (!view || busy) return;
    setBusy(true);
    haptic("tap");
    try {
      const r = await api<ClaimResult>("/api/me/farm/claim", { body: { key: newKey() } });
      haptic("success");
      setMainBalance(r.balance);
      toast(r.idempotent ? "Already claimed" : `+${pts(r.amount)} QUANT rewards claimed`, "success");
      await load();
      await refresh();
    } catch (e) {
      haptic("error");
      toast(e instanceof Error ? e.message : "Claim failed", "error");
      await load();
    } finally {
      setBusy(false);
    }
  }

  const capPct = view ? (view.dailyCapPoints > 0 ? (Number(view.claimedToday) / view.dailyCapPoints) * 100 : 0) : 0;

  return (
    <div className="space-y-5">
      <section className="card relative overflow-hidden p-5">
        <div className="pointer-events-none absolute -right-16 -top-16 h-56 w-56 rounded-full bg-mint/10 blur-3xl" aria-hidden />
        <div className="relative flex items-start justify-between gap-3">
          <div>
            <p className="eyebrow">Total balance</p>
            <p className="mt-1 font-display text-[40px] font-extrabold leading-none tabular-nums">
              {pts(profile.balances.total)}
              <span className="ml-1.5 align-top text-xs font-semibold text-muted">QUANT</span>
            </p>
            <p className="mt-2 text-xs text-muted">
              {pts(profile.balances.main)} available{Number(profile.balances.frozen) > 0 ? ` · ${pts(profile.balances.frozen)} frozen` : ""}
            </p>
          </div>
          <div className="flex flex-col items-end gap-1.5">
            <span className="chip-violet">Lv {profile.agent.level} · {profile.agent.name}</span>
            <span className={profile.agent.status === "ACTIVE" ? "chip-mint" : "chip-gold"}>{profile.agent.status === "ACTIVE" ? "Agent online" : "Preview"}</span>
          </div>
        </div>
        <div className="relative mt-5">
          <div className="mb-1.5 flex items-center justify-between text-[11px] text-muted">
            <span>Agent XP · {profile.agent.nextLevel ? `next: ${profile.agent.name === "Oracle" ? "" : ""}Lv ${profile.agent.nextLevel}` : "max level"}</span>
            <span className="tabular-nums">{Math.round(profile.agent.progressToNext)}%</span>
          </div>
          <Progress value={profile.agent.progressToNext} />
          {profile.agent.nextThreshold ? <p className="mt-1.5 text-[11px] text-muted">{pts(profile.agent.nextThreshold)} lifetime rewards to level up</p> : null}
        </div>
      </section>

      <section className="card p-5" aria-label="Agent farm">
        <div className="flex items-center justify-between">
          <p className="eyebrow">Agent farm</p>
          {view ? <span className="chip">{view.ratePointsPerHour} pts / hour</span> : null}
        </div>
        {!view ? (
          <div className="mt-4 space-y-3">
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-12 w-full" />
          </div>
        ) : error ? (
          <div className="py-6 text-center">
            <p className="text-sm text-danger">{error}</p>
            <button className="btn-ghost btn-sm mt-3" onClick={() => void load()}>
              Retry
            </button>
          </div>
        ) : (
          <>
            <div className="mt-3 flex items-center gap-4">
              <div className="relative flex h-20 w-20 shrink-0 items-center justify-center">
                <div className="absolute inset-0 rounded-full border-2 border-mint/20" />
                <div className={`absolute inset-0 rounded-full border-2 border-transparent border-t-mint ${blocked ? "" : "animate-spin [animation-duration:3s]"}`} aria-hidden />
                <IconFarm size={30} className="text-mint" />
              </div>
              <div className="min-w-0">
                <p className={`font-display text-4xl font-extrabold tabular-nums transition-opacity ${blocked ? "opacity-40" : ""}`}>
                  {blocked ? "—" : live.display}
                </p>
                <p className="text-xs text-muted">{blocked ? "Farm is paused" : view.capped ? "Accrual capped for today's rest window" : "Unclaimed points, ticking live"}</p>
              </div>
            </div>

            {view.reason && !needTasks ? (
              <p className="mt-3 flex items-center gap-2 rounded-md bg-gold/10 px-3 py-2 text-xs text-gold">
                <IconClock size={14} className="shrink-0" /> {view.reason}
              </p>
            ) : null}

            {needTasks && view.compulsory ? (
              <div className="mt-4 rounded-md border border-violet/25 bg-violet/10 p-3">
                <p className="flex items-center gap-2 text-sm font-medium">
                  <IconLock size={16} className="text-[#b9d4ff]" /> Unlock farming: complete required tasks
                </p>
                <p className="mt-1 text-xs text-muted">
                  {view.compulsory.completed} of {view.compulsory.required} done
                </p>
                <Progress value={(view.compulsory.completed / Math.max(1, view.compulsory.required)) * 100} className="mt-2" />
                <button className="btn-ghost btn-sm mt-3" onClick={onGoTasks}>
                  Go to tasks <IconChevron size={14} />
                </button>
              </div>
            ) : null}

            <button className={`mt-5 w-full ${canPress ? "btn-primary" : "btn-ghost"} py-4 text-base`} onClick={claim} disabled={!canPress} aria-busy={busy}>
              {busy ? <Spinner size={18} /> : <IconFarm size={20} />}
              {blocked ? "Farming paused" : needTasks ? "Complete tasks to claim" : waitMs > 0 ? `Next claim in ${fmtDuration(waitMs)}` : live.milli < view.minClaimPoints * 1000 ? `Need ${view.minClaimPoints} pts to claim` : "Claim rewards"}
            </button>

            <div className="mt-4">
              <div className="mb-1.5 flex justify-between text-[11px] text-muted">
                <span>Today's cap</span>
                <span className="tabular-nums">
                  {pts(view.claimedToday)} / {pts(view.dailyCapPoints)}
                </span>
              </div>
              <Progress value={capPct} />
            </div>
          </>
        )}
      </section>

      <section>
        <SectionTitle eyebrow="Shortcuts" title="Keep growing" />
        <div className="grid grid-cols-3 gap-2.5">
          {[
            { label: "Tasks", icon: <IconTasks size={22} />, tab: "tasks" as TabId },
            { label: "Friends", icon: <IconFriends size={22} />, tab: "friends" as TabId },
            { label: "Gifts", icon: <IconGift size={22} />, tab: "gifts" as TabId },
          ].map((a) => (
            <button
              key={a.label}
              className="card-2 flex flex-col items-center gap-2 py-4 text-sm font-medium transition hover:border-mint/30 hover:bg-mint/[0.04]"
              onClick={() => {
                haptic("tap");
                go(a.tab);
              }}
            >
              <span className="text-mint">{a.icon}</span>
              {a.label}
            </button>
          ))}
        </div>
      </section>

      <section>
        <SectionTitle eyebrow="Ledger" title="Recent claims" />
        {view && history.length === 0 ? <p className="rounded-md border border-dashed border-white/10 p-5 text-center text-sm text-muted">Your first claim will show up here.</p> : null}
        {!view ? <Skeleton className="h-24 w-full" /> : null}
        <ul className="divide-y divide-white/[0.05] overflow-hidden rounded-md border border-white/[0.06] bg-surface/50">
          {history.map((h) => (
            <li key={h.id} className="flex items-center justify-between px-4 py-3">
              <div>
                <p className="text-sm font-medium">+{pts(h.amount)} QUANT</p>
                <p className="text-[11px] text-muted">{timeAgo(h.createdAt)}</p>
              </div>
              <span className="text-xs text-muted tabular-nums">{new Date(h.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
            </li>
          ))}
        </ul>
      </section>

      <Disclaimer />
    </div>
  );
}
