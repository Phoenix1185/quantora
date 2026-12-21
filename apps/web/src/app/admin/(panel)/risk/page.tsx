"use client";

import Link from "next/link";
import { useState } from "react";
import { api, fmtDate, timeAgo } from "@/lib/client";
import { errMsg, useApi } from "@/components/admin/hooks";
import { Alert, Empty, Loading, PageHeader, Panel, Tag } from "@/components/admin/ui";

interface UserSummary { id: string; telegramId: string; username: string | null; firstName: string | null; status: string; referralCode: string }
interface Event {
  id: string; type: string; severity: string; score: number; status: string; createdAt: string;
  evidence: { relatedUserIds?: string[]; signals?: { sameDevice?: boolean; sameIp?: boolean; sameAgent?: boolean; sameReferrer?: boolean; overlapWindowMinutes?: number; overlapSameDevice?: boolean; overlapSameIp?: boolean; overlapSameAgent?: boolean }; referralRewardsHeld?: boolean };
  user: UserSummary;
}
interface Cluster extends Event {
  memberIds: string[]; members: UserSummary[]; eventCount: number; firstDetectedAt: string; lastDetectedAt: string;
  accessSignals: { userId: string; count: number; firstAt: string | null; lastAt: string | null }[];
  events: Event[];
}

export default function RiskPage() {
  const { data, error, loading, reload } = useApi<Cluster[]>("/api/admin/risk");
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const review = async (id: string, status: "DISMISSED" | "CONFIRMED") => {
    const note = window.prompt(status === "DISMISSED" ? "Why is this flag a false positive?" : "Review note for confirmed abuse:");
    if (!note || note.trim().length < 3) return;
    setBusy(id); setMsg(null);
    try { await api(`/api/admin/risk/${id}`, { method: "POST", body: { status, note } }); await reload(); }
    catch (e) { setMsg(errMsg(e)); }
    finally { setBusy(null); }
  };

  return (
    <>
      <PageHeader eyebrow="Security" title="Risk review" sub="Automatic account-cluster and referral-abuse flags. Shared networks are evidence, not proof; review before permanent action." />
      {msg ? <Alert kind="error">{msg}</Alert> : null}
      {error ? <Alert kind="error">{error}</Alert> : loading && !data ? <Loading /> : null}
      {data && data.length === 0 ? <Panel><Empty>No open risk clusters.</Empty></Panel> : null}
      <div className="space-y-4">
        {data?.map((cluster) => {
          const s = cluster.evidence.signals ?? {};
          return <Panel key={cluster.id}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2"><Tag value={cluster.severity} /><span className="font-semibold">{cluster.type.replaceAll("_", " ")}</span><span className="text-xs text-muted">score {cluster.score}</span><span className="text-xs text-muted">{cluster.memberIds.length} members · {cluster.eventCount} events</span></div>
                <p className="mt-1 text-xs text-muted">First detected {timeAgo(cluster.firstDetectedAt)} · last {fmtDate(cluster.lastDetectedAt)}</p>
              </div>
              <div className="flex gap-2"><button className="admin-btn" disabled={busy === cluster.id} onClick={() => void review(cluster.id, "DISMISSED")}>Dismiss</button><button className="admin-btn-primary" disabled={busy === cluster.id} onClick={() => void review(cluster.id, "CONFIRMED")}>Confirm abuse</button></div>
            </div>
            <div className="mt-4 grid gap-3 text-sm md:grid-cols-3">
              <div><p className="text-xs text-muted">Member accounts</p><div className="space-y-1">{cluster.members.map((member) => <div key={member.id}><Link className="text-mint hover:underline" href={`/admin/users/${member.id}`}>{member.firstName ?? member.username ?? "Member"}</Link><span className="ml-2 font-mono text-xs text-muted">{member.telegramId}</span><span className="ml-2 text-xs">{member.status}</span></div>)}</div></div>
              <div><p className="text-xs text-muted">Signals</p><p>{s.sameDevice ? "Same device · " : ""}{s.sameIp ? "Same IP · " : ""}{s.sameAgent ? "Same browser · " : ""}{s.sameReferrer ? "Same referrer" : "No shared referrer"}</p><p className="text-xs text-muted">Fresh overlap: {s.overlapSameDevice && s.overlapSameIp && s.overlapSameAgent ? "yes" : "no"}{s.overlapWindowMinutes ? ` (${s.overlapWindowMinutes}m window)` : ""}</p><p className="text-xs text-gold">{cluster.evidence.referralRewardsHeld ? "Referral rewards held pending review" : "No reward hold"}</p></div>
              <div><p className="text-xs text-muted">Recent access activity</p>{cluster.accessSignals.map((activity) => <p key={activity.userId} className="text-xs"><span className="font-mono">{activity.userId.slice(0, 10)}…</span>: {activity.count} signal{activity.count === 1 ? "" : "s"}{activity.lastAt ? ` · last ${fmtDate(activity.lastAt)}` : ""}</p>)}</div>
            </div>
            <details className="mt-4"><summary className="cursor-pointer text-sm text-mint">Show event history ({cluster.events.length})</summary><div className="mt-2 space-y-2 border-t border-white/10 pt-2">{cluster.events.map((event) => <div key={event.id} className="flex flex-wrap items-center justify-between gap-2 text-xs"><span><Tag value={event.status} /> <span className="ml-1">{event.type.replaceAll("_", " ")} · {event.user.firstName ?? event.user.username ?? event.user.id.slice(0, 10)} · score {event.score}</span></span><span className="text-muted">{fmtDate(event.createdAt)}</span></div>)}</div></details>
          </Panel>;
        })}
      </div>
    </>
  );
}
