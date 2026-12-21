"use client";

import { useCallback, useEffect, useState } from "react";
import { api, qpts, timeAgo } from "@/lib/client";
import { haptic, tg } from "@/lib/telegram";
import type { ReferralSummary, ReferralTree } from "@/lib/types";
import { Avatar, CopyButton, Disclaimer, EmptyState, IconCheck, IconFriends, SectionTitle, Skeleton, useToast } from "./ui";

export function FriendsView() {
  const [summary, setSummary] = useState<ReferralSummary | null>(null);
  const [tree, setTree] = useState<ReferralTree[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const toast = useToast();

  const load = useCallback(async () => {
    try {
      const r = await api<{ summary: ReferralSummary; tree: ReferralTree[] }>("/api/me/referrals");
      setSummary(r.summary);
      setTree(r.tree);
      setErr(null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not load your circle");
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  function share() {
    if (!summary) return;
    haptic("tap");
    const text = `Join me on QUANTORA AI Agent and farm QUANT rewards with your own AI agent. Free, no purchase needed.`;
    const shareUrl = `https://t.me/share/url?url=${encodeURIComponent(summary.referralLink)}&text=${encodeURIComponent(text)}`;
    const w = tg();
    if (w) w.openTelegramLink(shareUrl);
    else window.open(shareUrl, "_blank", "noopener,noreferrer");
    toast("Pick a friend to share with", "info");
  }

  return (
    <div className="space-y-5">
      <section className="card relative overflow-hidden p-5">
        <div className="pointer-events-none absolute -left-12 -top-12 h-48 w-48 rounded-full bg-violet/20 blur-3xl" aria-hidden />
        <p className="eyebrow">Your circle</p>
        <h1 className="mt-1 text-2xl font-bold">Invite friends, grow together</h1>
        <p className="mt-1.5 text-sm text-muted">When a friend joins with your link and completes their first qualifying action, you may receive a one-time QUANT rewards bonus. Rewards apply only to friends you invite directly.</p>

        <div className="relative mt-5 rounded-md border border-mint/20 bg-mint/[0.06] p-4">
          <p className="text-[11px] uppercase tracking-wider text-muted">Your referral link</p>
          <p className="mt-1 truncate text-sm font-medium">{summary?.referralLink ?? "Loading…"}</p>
          <div className="mt-3 flex gap-2">
            <button className="btn-primary btn-sm flex-1" onClick={share} disabled={!summary}>
              <IconFriends size={16} /> Share invite
            </button>
            <CopyButton text={summary?.referralLink ?? ""} label="Copy link" />
          </div>
          {summary ? (
            <p className="mt-2.5 text-[11px] text-muted">
              Code: <span className="font-semibold text-mint">{summary.referralCode}</span>
            </p>
          ) : null}
        </div>
      </section>

      {err ? <div className="rounded-md border border-danger/30 bg-danger/10 p-3 text-sm text-danger">{err}</div> : null}

      <section className="grid grid-cols-3 gap-2">
        {[
          { v: summary ? String(summary.directCount) : "—", l: "Direct" },
          { v: summary ? String(summary.qualifiedCount) : "—", l: "Qualified" },
          { v: summary ? qpts(summary.pointsEarned) : "—", l: "QUANT earned" },
        ].map((s) => (
          <div key={s.l} className="stat min-w-0 px-2 py-3 text-center min-[400px]:p-4">
            <p className="stat-value min-w-0 break-words text-base min-[400px]:text-2xl [overflow-wrap:anywhere]">{s.v}</p>
            <p className="stat-label text-[9px] leading-tight tracking-[0.08em] min-[400px]:text-[10px]">{s.l}</p>
          </div>
        ))}
      </section>

      <section className="card p-5">
        <SectionTitle eyebrow="Direct invites" title="Your rewards bonus" />
        {!summary ? (
          <Skeleton className="h-32 w-full" />
        ) : (
          <ol className="space-y-2">
            {summary.levels.filter((l) => l.level === 1).map((l) => (
              <li key={l.level} className="flex min-w-0 flex-wrap items-center gap-3 rounded-md border border-white/[0.06] bg-white/[0.02] px-3 py-2.5">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-violet/20 font-display text-sm font-bold text-[#b9d4ff]">{l.level}</span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">Direct friend reward</p>
                  <p className="text-[11px] text-muted">{l.count} member{l.count === 1 ? "" : "s"} · {l.qualified} qualified</p>
                </div>
                <span className="chip-mint max-w-full shrink-0 whitespace-nowrap">+{qpts(l.points)} QUANT</span>
              </li>
            ))}
          </ol>
        )}
        <p className="mt-3 text-[11px] leading-relaxed text-muted">Bonuses are paid once per friend, when they first earn points in the app. It's a thank-you for inviting, not an income opportunity.</p>
      </section>

      <section>
        <SectionTitle eyebrow="Friends" title="Your direct invites" />
        {tree.length === 0 && summary ? <EmptyState icon={<IconFriends size={30} />} title="No friends yet" body="Share your link to start building your circle." /> : null}
        {tree.filter((lvl) => lvl.level === 1).map((lvl) => (
          <div key={lvl.level} className="mb-4">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted">Direct invites</p>
            <ul className="space-y-2">
              {lvl.members.map((m) => (
                <li key={m.id} className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-2 rounded-md border border-white/[0.06] bg-surface/60 px-3 py-2.5">
                  <Avatar name={m.name} size={34} />
                  <div className="min-w-0">
                    <p className="break-words text-sm font-medium [overflow-wrap:anywhere]">{m.name}</p>
                    <p className="break-words text-[11px] text-muted">{m.username ? `@${m.username} · ` : ""}joined {timeAgo(m.joinedAt)}</p>
                  </div>
                  <div className="col-start-2 flex min-w-0 flex-wrap items-center justify-between gap-2">
                    {m.qualified ? (
                      <span className="chip-mint"><IconCheck size={12} /> Active</span>
                    ) : (
                      <span className="chip">Pending</span>
                    )}
                    <span className="max-w-full break-all text-xs font-semibold tabular-nums text-mint">+{qpts(m.points)} QUANT</span>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        ))}
        {summary && tree.length > 0 ? <p className="text-[11px] text-muted">Names are shown only for people who joined through your link.</p> : null}
      </section>

      <Disclaimer>{summary?.disclaimer ?? "Referral activity credits eligible QUANT rewards to your account after qualification checks."}</Disclaimer>
    </div>
  );
}
