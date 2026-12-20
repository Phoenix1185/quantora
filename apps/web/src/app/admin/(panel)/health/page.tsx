"use client";

import { pts, qpts, timeAgo } from "@/lib/client";
import { useApi } from "@/components/admin/hooks";
import { Alert, Kpi, Loading, PageHeader, Panel } from "@/components/admin/ui";

interface Health {
  db: boolean;
  dbLatencyMs: number;
  outbox: Record<string, number>;
  pendingSubmissions: number;
  ledger: { ok: boolean; mintBalance: string; userSum: string; drift: string; discrepancies: number; accountsChecked: number } | null;
}

export default function HealthPage() {
  const { data, error, loading, reload } = useApi<Health>("/api/admin/health");
  return (
    <>
      <PageHeader eyebrow="Overview" title="System health" sub="Database latency, the bot delivery outbox and the append-only ledger balance check. The ledger is double-entry: the sum of every member balance must equal the mint account." actions={<button className="admin-btn" onClick={() => void reload()}>Re-check</button>} />
      {error ? <Alert kind="error">{error}</Alert> : loading && !data ? <Loading rows={5} /> : null}
      {data ? (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Kpi label="Database" value={data.db ? "Online" : "Offline"} tone={data.db ? "mint" : "danger"} hint={`${data.dbLatencyMs} ms`} />
            <Kpi label="Outbox pending" value={pts(data.outbox.PENDING ?? 0)} tone="gold" hint={`${pts(data.outbox.FAILED ?? 0)} failed · ${pts(data.outbox.DEAD ?? 0)} dead`} />
            <Kpi label="Pending submissions" value={pts(data.pendingSubmissions)} hint="Awaiting staff review" />
            <Kpi label="Ledger" value={data.ledger ? (data.ledger.ok ? "Balanced" : "Drift detected") : "—"} tone={data.ledger?.ok ? "mint" : "danger"} hint={data.ledger ? `${data.ledger.accountsChecked} accounts checked` : undefined} />
          </div>
          {data.ledger ? (
            <div className="mt-4 grid gap-4 md:grid-cols-3">
              <Panel title="Mint account"><p className="font-display text-xl font-bold tabular-nums">{qpts(data.ledger.mintBalance)}</p><p className="text-xs text-muted">QUANT issued minus returned</p></Panel>
              <Panel title="Sum of member balances"><p className="font-display text-xl font-bold tabular-nums">{qpts(data.ledger.userSum)}</p><p className="text-xs text-muted">Main + frozen across all members</p></Panel>
              <Panel title="Drift"><p className={`font-display text-xl font-bold tabular-nums ${data.ledger.ok ? "text-mint" : "text-danger"}`}>{qpts(data.ledger.drift)}</p><p className="text-xs text-muted">{data.ledger.discrepancies} discrepanc{data.ledger.discrepancies === 1 ? "y" : "ies"}</p></Panel>
            </div>
          ) : null}
          <Panel title="Outbox" className="mt-4">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {["PENDING", "SENT", "FAILED", "DEAD"].map((k) => (
                <div key={k} className="rounded-md border border-white/[0.06] p-3"><p className="stat-label">{k.toLowerCase()}</p><p className="font-display text-lg font-bold tabular-nums">{pts(data.outbox[k] ?? 0)}</p></div>
              ))}
            </div>
            <p className="mt-3 text-xs text-muted">If the outbox keeps growing, the bot worker is not running or the bot token is invalid. Check <code className="font-mono">docker compose logs bot</code>.</p>
          </Panel>
          <p className="mt-4 text-xs text-muted">Last check {timeAgo(new Date().toISOString())}. Health checks run against the live database and are not cached.</p>
        </>
      ) : null}
    </>
  );
}
