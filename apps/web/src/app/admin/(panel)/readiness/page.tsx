"use client";

import { useApi } from "@/components/admin/hooks";
import { Alert, Kpi, Loading, PageHeader, Panel } from "@/components/admin/ui";

interface Check { key: string; area: string; label: string; state: "ready" | "not_configured" | "blocked"; detail: string; required: boolean }
interface Readiness { mode: "points-only" | "real-money-requested"; canEnableRealMoney: false; checks: Check[] }

const stateLabel = { ready: "Safe", not_configured: "Not configured", blocked: "Blocked" } as const;

export default function ReadinessPage() {
  const { data, error, loading, reload } = useApi<Readiness>("/api/admin/readiness");
  const blocked = data?.checks.filter((x) => x.state === "blocked").length ?? 0;
  return (
    <>
      <PageHeader eyebrow="Governance" title="Production readiness" sub="Blueprint coverage and launch gates for the real-money requirements. This page never enables funds, wallets, or live trading." actions={<button className="admin-btn" onClick={() => void reload()}>Re-check</button>} />
      {error ? <Alert kind="error">{error}</Alert> : loading && !data ? <Loading rows={6} /> : null}
      {data ? (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <Kpi label="Current mode" value={data.mode === "points-only" ? "Points-only" : "Requested"} tone="gold" hint="Safe default" />
            <Kpi label="Launch gate" value="Disabled" tone="danger" hint="Cannot be enabled by config alone" />
            <Kpi label="Blocked checks" value={String(blocked)} tone={blocked ? "danger" : "mint"} hint="Required before launch" />
          </div>
          <Panel title="Required checks" sub="No secrets or credential values are displayed.">
            <div className="mt-1 space-y-2">
              {data.checks.map((check) => (
                <div key={check.key} className="rounded-md border border-white/[0.06] bg-white/[0.02] p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2"><span className={`h-2 w-2 rounded-full ${check.state === "ready" ? "bg-mint" : check.state === "not_configured" ? "bg-gold" : "bg-danger"}`} /><p className="font-medium">{check.label}</p></div>
                    <span className={`rounded-full px-2 py-1 text-[10px] font-semibold uppercase tracking-wide ${check.state === "ready" ? "bg-mint/10 text-mint" : check.state === "not_configured" ? "bg-gold/10 text-gold" : "bg-danger/10 text-danger"}`}>{stateLabel[check.state]}</span>
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-muted">{check.detail}</p>
                </div>
              ))}
            </div>
          </Panel>
          <Alert kind="info">The current market preview and points ledger remain available. Do not describe points as USDT, show preview P&amp;L as live performance, or accept wallet addresses until the required integrations and reviews are complete.</Alert>
        </>
      ) : null}
    </>
  );
}
