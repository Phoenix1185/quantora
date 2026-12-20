"use client";

import { useCallback, useEffect, useState } from "react";
import { api, fmtDate, qpts } from "@/lib/client";
import { haptic } from "@/lib/telegram";
import type { GiftList } from "@/lib/types";
import { useApp } from "./appContext";
import { Disclaimer, fmtDuration, IconCheck, IconClock, IconGift, IconLock, SectionTitle, Skeleton, Spinner, useCountdown, useToast } from "./ui";

export function GiftsView() {
  const { refresh, setMainBalance } = useApp();
  const toast = useToast();
  const [data, setData] = useState<GiftList | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await api<GiftList>("/api/me/gifts"));
      setErr(null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not load gifts");
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const nextAt = data?.daily && !data.daily.canClaim && data.daily.claimedToday ? data.daily.nextAt : null;
  const msLeft = useCountdown(nextAt, 30_000);

  async function run(id: string, fn: () => Promise<{ points: string; balance: string }>) {
    setBusy(id);
    try {
      const r = await fn();
      haptic("success");
      setMainBalance(r.balance);
      toast("Reward credited. Rewards are not funds.", "success");
      setCode("");
      await load();
      await refresh();
    } catch (e) {
      haptic("error");
      toast(e instanceof Error ? e.message : "Could not claim", "error");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-5">
      <section className="card relative overflow-hidden p-5">
        <div className="pointer-events-none absolute -right-10 -top-10 h-44 w-44 rounded-full bg-gold/15 blur-3xl" aria-hidden />
        <p className="eyebrow">Rewards</p>
        <h1 className="mt-1 text-2xl font-bold">Gifts and drops</h1>
        <p className="mt-1.5 text-sm text-muted">Free QUANT rewards from us, to you. Daily gifts, welcome gifts and promo codes.</p>
      </section>

      {err ? <div className="rounded-md border border-danger/30 bg-danger/10 p-3 text-sm text-danger">{err}</div> : null}

      {data === null ? (
        <div className="space-y-3">
          <Skeleton className="h-32 w-full" />
          <Skeleton className="h-32 w-full" />
        </div>
      ) : !data.enabled ? (
        <div className="card p-5 text-sm text-muted">Gifts are paused right now. Please check back later.</div>
      ) : (
        <>
          <section className="card p-5" aria-label="Daily gift">
            <div className="flex items-start gap-4">
              <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-lg bg-gold/15 text-gold">
                <IconGift size={26} />
              </span>
              <div className="flex-1">
                <div className="flex items-start justify-between gap-2">
                  <h2 className="font-semibold">{data.daily?.title ?? "Daily gift"}</h2>
                  <span className="chip-gold">+{qpts(data.daily?.points ?? 0)}</span>
                </div>
                <p className="mt-1 text-sm text-muted">{data.daily?.description ?? "A small thank-you for showing up."}</p>
                {data.daily?.requiresCompulsoryTasks && !data.daily.compulsoryDone ? (
                  <p className="mt-2 flex items-center gap-1.5 text-xs text-gold">
                    <IconLock size={13} /> Complete the required tasks to unlock.
                  </p>
                ) : null}
                <button
                  className={`mt-4 w-full ${data.daily?.canClaim ? "btn-primary" : "btn-ghost"}`}
                  disabled={!data.daily?.canClaim || busy !== null}
                  onClick={() => data.daily && run("daily", () => api("/api/me/gifts/daily", { method: "POST" }))}
                >
                  {busy === "daily" ? <Spinner size={16} /> : data.daily?.claimedToday ? <IconCheck size={16} /> : <IconGift size={16} />}
                  {data.daily?.canClaim ? "Claim daily gift" : data.daily?.claimedToday ? (msLeft > 0 ? `Next gift in ${fmtDuration(msLeft)}` : "Claimed today") : data.daily?.reason ?? "Not available"}
                </button>
              </div>
            </div>
          </section>

          <section className="card p-5">
            <SectionTitle eyebrow="Redeem" title="Have a promo code?" />
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (code.trim()) void run("promo", () => api("/api/me/gifts/promo", { body: { code } }));
              }}
            >
              <input className="input flex-1 uppercase tracking-wider" placeholder="QUANTORA50" maxLength={32} value={code} onChange={(e) => setCode(e.target.value)} aria-label="Promo code" autoCapitalize="characters" autoComplete="off" />
              <button className="btn-primary" disabled={busy !== null || code.trim().length < 3} type="submit">
                {busy === "promo" ? <Spinner size={16} /> : null} Redeem
              </button>
            </form>
            {data.promos.length ? (
              <ul className="mt-3 space-y-2">
                {data.promos.map((p) => (
                  <li key={p.id} className="flex items-center justify-between gap-2 rounded-md border border-white/[0.06] bg-white/[0.02] px-3 py-2.5">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">{p.title}</p>
                      <p className="text-[11px] text-muted">+{qpts(p.points)} QUANT{p.endsAt ? ` · until ${fmtDate(p.endsAt, false)}` : ""}</p>
                    </div>
                    {p.claimed ? <span className="chip-mint"><IconCheck size={12} /> Used</span> : <span className="chip">Code</span>}
                  </li>
                ))}
              </ul>
            ) : null}
          </section>

          <section>
            <SectionTitle eyebrow="Drops" title="Active campaigns" />
            {data.campaigns.length === 0 ? (
              <p className="rounded-md border border-dashed border-white/10 p-5 text-center text-sm text-muted">No live drops right now. Your daily gift is always here.</p>
            ) : (
              <ul className="space-y-3">
                {data.campaigns.map((c) => {
                  const done = c.claimedCount >= c.perUserLimit;
                  return (
                    <li key={c.id} className="card p-4">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="font-semibold">{c.title}</p>
                          <p className="mt-0.5 text-xs text-muted">{c.description ?? "Limited gift drop."}</p>
                          {c.endsAt ? (
                            <p className="mt-1 flex items-center gap-1 text-[11px] text-muted">
                              <IconClock size={11} /> Ends {fmtDate(c.endsAt, false)}
                            </p>
                          ) : null}
                        </div>
                        <span className="chip-gold">+{qpts(c.points)}</span>
                      </div>
                      <button
                        className={`mt-3 w-full ${c.canClaim ? "btn-primary" : "btn-ghost"}`}
                        disabled={!c.canClaim || busy !== null}
                        onClick={() => run(c.id, () => api(`/api/gifts/${c.id}/claim`, { method: "POST" }))}
                      >
                        {busy === c.id ? <Spinner size={16} /> : done ? <IconCheck size={16} /> : null}
                        {done ? `Claimed ${c.claimedCount}/${c.perUserLimit}` : c.canClaim ? "Claim" : c.reason ?? "Unavailable"}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </>
      )}

      <Disclaimer>{data?.disclaimer}</Disclaimer>
    </div>
  );
}
