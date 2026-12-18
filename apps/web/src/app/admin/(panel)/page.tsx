"use client";

import Link from "next/link";
import { useEffect } from "react";
import { pts, timeAgo } from "@/lib/client";
import { useApi } from "@/components/admin/hooks";
import { Alert, Empty, Kpi, Loading, PageHeader, Panel, Spark, Tag } from "@/components/admin/ui";

interface Series {
  day: string;
  value: number;
}
interface Dash {
  users: { total: number; new7d: number; new30d: number; active7d: number; qualified: number };
  points: { outstanding: string; issued: string };
  claimsToday: { count: number; total: string };
  tasks: { pendingSubmissions: number; active: number; approved: number };
  support: { openTickets: number };
  referrals: { total: number; qualified: number };
  broadcasts: { total: number; recent: { id: string; title: string; status: string; targetCount: number; sentCount: number; createdAt: string }[] };
  series: { signups: Series[]; claims: Series[]; taskRewards: Series[]; issued: Series[] };
  outbox: { pending: number; failed: number; dead: number; oldestPending: string | null };
  recentAudit: { id: string; actorType: string; actorLabel: string | null; action: string; entityType: string | null; createdAt: string }[];
  recentUsers: { id: string; username: string | null; firstName: string | null; createdAt: string; qualifiedAt: string | null }[];
}

export default function DashboardPage() {
  const { data, error, loading, reload } = useApi<Dash>("/api/admin/dashboard");

  useEffect(() => {
    const timer = window.setInterval(() => void reload(), 30_000);
    return () => window.clearInterval(timer);
  }, [reload]);

  if (error && !data) return <Alert kind="error">{error}</Alert>;
  if (loading && !data) return <Loading rows={8} />;
  if (!data) return null;
  const d = data;

  return (
    <>
      <PageHeader eyebrow="Overview" title="Control centre" sub="Reward mode platform: virtual QUANT rewards, no cash value, no deposits or withdrawals. All admin actions are audited." actions={<Link className="admin-btn" href="/admin/health">System health</Link>} />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Kpi label="Total members" value={pts(d.users.total)} hint={`${d.users.new7d} new in 7 days`} />
        <Kpi label="Active (7d)" value={pts(d.users.active7d)} hint={`${d.users.qualified} qualified`} tone="mint" />
        <Kpi label="Outstanding rewards" value={pts(d.points.outstanding)} hint={`${pts(d.points.issued)} issued lifetime`} tone="gold" />
        <Kpi label="Farm claims today" value={pts(d.claimsToday.count)} hint={`${pts(d.claimsToday.total)} points`} tone="violet" />
      </div>

      <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Link href="/admin/submissions?status=pending" className="card p-4 transition hover:border-gold/40">
          <p className="stat-label">Pending reviews</p>
          <p className="mt-1 font-display text-2xl font-bold text-gold">{pts(d.tasks.pendingSubmissions)}</p>
          <p className="text-[11px] text-muted">{d.tasks.active} active tasks · {pts(d.tasks.approved)} approvals</p>
        </Link>
        <Link href="/admin/support" className="card p-4 transition hover:border-gold/40">
          <p className="stat-label">Open tickets</p>
          <p className="mt-1 font-display text-2xl font-bold">{pts(d.support.openTickets)}</p>
          <p className="text-[11px] text-muted">Support inbox</p>
        </Link>
        <Link href="/admin/reports" className="card p-4 transition hover:border-gold/40">
          <p className="stat-label">Referrals</p>
          <p className="mt-1 font-display text-2xl font-bold">{pts(d.referrals.total)}</p>
          <p className="text-[11px] text-muted">{pts(d.referrals.qualified)} qualified (one level of rewards per action)</p>
        </Link>
        <Link href="/admin/broadcasts" className="card p-4 transition hover:border-gold/40">
          <p className="stat-label">Broadcasts</p>
          <p className="mt-1 font-display text-2xl font-bold">{pts(d.broadcasts.total)}</p>
          <p className="text-[11px] text-muted">Bot delivery queue: {d.outbox.pending} pending · {d.outbox.failed} failed</p>
        </Link>
      </div>

      <div className="mt-6">
        {error ? <Alert kind="error">Could not refresh activity: {error}</Alert> : null}
        <Panel title="Recent recorded activity" actions={<Link className="text-xs text-mint hover:underline" href="/admin/activity">View log</Link>}>
          {d.recentAudit.length === 0 ? (
            <Empty>Nothing logged yet.</Empty>
          ) : (
            <ul className="space-y-2 text-xs">
              {d.recentAudit.map((a) => (
                <li key={a.id} className="flex items-start justify-between gap-2">
                  <span className="truncate">
                    <span className="font-mono text-[11px] text-text">{a.action}</span>
                    <span className="block text-muted">{a.actorLabel ?? a.actorType}</span>
                  </span>
                  <span className="shrink-0 text-muted">{timeAgo(a.createdAt)}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <p className="mt-2 text-xs text-muted">Latest recorded member, staff and system events. Not every interaction is logged.</p>
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        <Panel title="Sign-ups · last 14 days">
          <Spark data={d.series.signups.map((s) => s.value)} />
          <p className="mt-1 text-xs text-muted">
            {pts(d.series.signups.reduce((a, b) => a + b.value, 0))} members joined in the period
          </p>
        </Panel>
        <Panel title="Points issued · last 14 days">
          <Spark data={d.series.issued.map((s) => s.value)} tone="#FFC95A" />
          <p className="mt-1 text-xs text-muted">{pts(d.series.issued.reduce((a, b) => a + b.value, 0))} points minted</p>
        </Panel>
        <Panel title="Farm claims · points per day">
          <Spark data={d.series.claims.map((s) => s.value)} tone="#C4FF3D" />
        </Panel>
        <Panel title="Task rewards · points per day">
          <Spark data={d.series.taskRewards.map((s) => s.value)} tone="#2E82FF" />
        </Panel>
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        <Panel title="New members" className="lg:col-span-1">
          {d.recentUsers.length === 0 ? (
            <Empty>No members yet.</Empty>
          ) : (
            <ul className="divide-y divide-white/[0.06]">
              {d.recentUsers.map((u) => (
                <li key={u.id}>
                  <Link href={`/admin/users/${u.id}`} className="flex items-center justify-between gap-3 py-2 text-sm hover:text-mint">
                    <span className="truncate">{u.firstName ?? u.username ?? "Member"}</span>
                    <span className="shrink-0 text-xs text-muted">{timeAgo(u.createdAt)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel title="Recent broadcasts" className="lg:col-span-1">
          {d.broadcasts.recent.length === 0 ? (
            <Empty>No broadcasts yet.</Empty>
          ) : (
            <ul className="space-y-3">
              {d.broadcasts.recent.map((b) => (
                <li key={b.id} className="flex items-center justify-between gap-3 text-sm">
                  <Link href={`/admin/broadcasts?id=${b.id}`} className="truncate hover:text-mint">
                    {b.title}
                  </Link>
                  <span className="shrink-0 text-xs text-muted">
                    {b.sentCount}/{b.targetCount}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>

      </div>

      <div className="mt-6 card p-4 text-xs text-muted">
        <Tag value="POINTS-ONLY" /> QUANT rewards are virtual in-app rewards. They have no cash value and cannot be bought, sold, deposited or withdrawn. Trading views are preview and are not connected to live execution.
      </div>
    </>
  );
}
