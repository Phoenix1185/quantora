"use client";

import Link from "next/link";
import { useState } from "react";
import { api, fmtDate, timeAgo } from "@/lib/client";
import { errMsg, useApi } from "@/components/admin/hooks";
import { Alert, Empty, Loading, PageHeader, Panel, Tag } from "@/components/admin/ui";

interface Row {
  id: string;
  type: string;
  severity: string;
  score: number;
  status: string;
  evidence: { relatedUserIds?: string[]; signals?: { sameDevice?: boolean; sameIp?: boolean; sameAgent?: boolean; sameReferrer?: boolean }; referralRewardsHeld?: boolean };
  createdAt: string;
  user: { id: string; telegramId: string; username: string | null; firstName: string | null; status: string; referralCode: string };
}

export default function RiskPage() {
  const { data, error, loading, reload } = useApi<Row[]>("/api/admin/risk");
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
      {data && data.length === 0 ? <Panel><Empty>No open risk flags.</Empty></Panel> : null}
      <div className="space-y-4">
        {data?.map((r) => {
          const s = r.evidence.signals ?? {};
          return <Panel key={r.id}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2"><Tag value={r.severity} /><span className="font-semibold">{r.type.replaceAll("_", " ")}</span><span className="text-xs text-muted">score {r.score}</span></div>
                <p className="mt-1 text-xs text-muted">Detected {timeAgo(r.createdAt)} · {fmtDate(r.createdAt)}</p>
              </div>
              <div className="flex gap-2"><button className="admin-btn" disabled={busy === r.id} onClick={() => void review(r.id, "DISMISSED")}>Dismiss</button><button className="admin-btn-primary" disabled={busy === r.id} onClick={() => void review(r.id, "CONFIRMED")}>Confirm abuse</button></div>
            </div>
            <div className="mt-4 grid gap-3 text-sm md:grid-cols-3">
              <div><p className="text-xs text-muted">Account</p><Link className="text-mint hover:underline" href={`/admin/users/${r.user.id}`}>{r.user.firstName ?? r.user.username ?? "Member"}</Link><p className="font-mono text-xs text-muted">{r.user.telegramId}</p><p className="text-xs">Status: {r.user.status}</p></div>
              <div><p className="text-xs text-muted">Signals</p><p>{s.sameDevice ? "Same device · " : ""}{s.sameIp ? "Same IP · " : ""}{s.sameAgent ? "Same browser · " : ""}{s.sameReferrer ? "Same referrer" : "No shared referrer"}</p><p className="text-xs text-gold">{r.evidence.referralRewardsHeld ? "Referral rewards held pending review" : "No reward hold"}</p></div>
              <div><p className="text-xs text-muted">Related accounts</p><div className="flex flex-wrap gap-1">{(r.evidence.relatedUserIds ?? []).map((id) => <Link key={id} className="font-mono text-xs text-mint hover:underline" href={`/admin/users/${id}`}>{id.slice(0, 10)}…</Link>)}</div></div>
            </div>
          </Panel>;
        })}
      </div>
    </>
  );
}
