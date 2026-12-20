"use client";

import Link from "next/link";
import { pts, qpts } from "@/lib/client";
import { useApi } from "@/components/admin/hooks";
import { Alert, Empty, Kpi, Loading, PageHeader, Panel } from "@/components/admin/ui";

interface Overview {
  total: number;
  qualified: number;
  pointsDistributed: string;
  byLevel: { level: number; count: number; qualified: number; points: string }[];
  topReferrers: { userId: string; name: string; username: string | null; directCount: number; points: string }[];
}

export default function ReportsPage() {
  const { data, error, loading } = useApi<Overview>("/api/admin/referrals");
  return (
    <>
      <PageHeader eyebrow="Overview" title="Reports & referrals" sub="Referral rewards are one level of bonus points per qualified action, capped daily. There is no joining fee, deposit or purchase: only completed tasks and farm claims generate rewards." actions={<><a className="admin-btn" href="/api/admin/exports/users" download>Users CSV</a><a className="admin-btn" href="/api/admin/exports/ledger" download>Ledger CSV</a></>} />
      {error ? <Alert kind="error">{error}</Alert> : loading && !data ? <Loading /> : null}
      {data ? (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Kpi label="Total referrals" value={pts(data.total)} />
            <Kpi label="Qualified" value={pts(data.qualified)} tone="mint" hint={data.total ? `${Math.round((data.qualified / data.total) * 100)}% conversion` : undefined} />
            <Kpi label="QUANT distributed" value={qpts(data.pointsDistributed)} tone="gold" />
            <Kpi label="Top referrer" value={data.topReferrers[0] ? pts(data.topReferrers[0].directCount) : "—"} hint={data.topReferrers[0]?.name} />
          </div>
          <div className="mt-4 grid gap-4 lg:grid-cols-2">
            <Panel title="Referral rewards by level">
              {data.byLevel.length === 0 ? <Empty>No referral rewards paid yet.</Empty> : (
                <table className="table">
                  <thead><tr><th>Level</th><th className="text-right">Members</th><th className="text-right">Qualified</th><th className="text-right">Points</th></tr></thead>
                  <tbody>
                    {data.byLevel.map((l) => (
                      <tr key={l.level}><td>Level {l.level}</td><td className="text-right tabular-nums">{l.count}</td><td className="text-right tabular-nums">{l.qualified}</td><td className="text-right tabular-nums">{qpts(l.points)}</td></tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Panel>
            <Panel title="Top referrers">
              {data.topReferrers.length === 0 ? <Empty>No referrers yet.</Empty> : (
                <ul className="divide-y divide-white/[0.06]">
                  {data.topReferrers.map((r, i) => (
                    <li key={r.userId} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                      <span><span className="mr-2 text-muted">{i + 1}.</span><Link href={`/admin/users/${r.userId}`} className="hover:text-mint">{r.name}</Link> {r.username ? <span className="text-xs text-muted">@{r.username}</span> : null}</span>
                      <span className="text-xs text-muted">{r.directCount} refs · {qpts(r.points)} QUANT</span>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          </div>
          <p className="mt-4 text-xs text-muted">Exports are filtered from the ledger service. QUANT rewards are virtual in-app rewards. They have no cash value and cannot be bought, sold, deposited or withdrawn.</p>
        </>
      ) : null}
    </>
  );
}
