"use client";

import { useState } from "react";
import { api } from "@/lib/client";
import { useApi, errMsg } from "@/components/admin/hooks";
import { Alert, Empty, Field, Kpi, Loading, PageHeader, Panel, Tag } from "@/components/admin/ui";
import type { AdminWalletStatus, WalletOperationalCheck } from "@/lib/types";

type Withdrawal = { id: string; userId: string; amount: string; destination: string; network: string; status: string; createdAt: string; txHash?: string | null };

function checkState(check: WalletOperationalCheck | undefined): string {
  return check?.state || "UNKNOWN";
}

function CheckRow({ label, check, address }: { label: string; check: WalletOperationalCheck | undefined; address?: string | null }) {
  const missing = check?.missingPrerequisites ?? [];
  const state = checkState(check);
  const good = state === "READY" || state === "CONFIGURED";
  return <div className="rounded-md border border-white/[0.06] bg-white/[0.02] p-3">
    <div className="flex flex-wrap items-center justify-between gap-2"><span className="text-sm font-medium">{label}</span><Tag value={state} /></div>
    <p className="mt-1 text-xs text-muted">{check?.detail || "No status detail was returned."}</p>
    {address !== undefined ? <p className="mt-2 text-xs"><span className="text-muted">Funding address: </span><span className="break-all font-mono">{address || "Missing address"}</span></p> : null}
    {missing.length ? <p className="mt-2 text-xs text-gold"><span className="font-medium">Missing prerequisites: </span>{missing.join("; ")}</p> : good ? null : <p className="mt-2 text-xs text-gold">Missing prerequisites were not provided by the custody status service.</p>}
  </div>;
}

export default function WalletAdminPage() {
  const config = useApi<AdminWalletStatus>("/api/admin/wallet");
  const withdrawals = useApi<{ items: Withdrawal[] }>("/api/admin/withdrawals");
  const [selected, setSelected] = useState<Withdrawal | null>(null);
  const [txId, setTxId] = useState("");
  const [note, setNote] = useState("");
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const close = () => { setSelected(null); setTxId(""); setNote(""); };
  const action = async (name: "approve" | "reject" | "sent") => {
    if (!selected) return;
    setBusy(true); setMessage(null);
    try {
      await api(`/api/admin/withdrawals/${selected.id}`, { method: "POST", body: { action: name, txHash: txId.trim() || undefined, reason: note.trim() || undefined, idempotencyKey: `wallet-${name}:${selected.id}:${Date.now()}` } });
      setMessage({ kind: "ok", text: name === "approve" ? "Withdrawal approved for admin-managed manual transfer." : name === "reject" ? "Withdrawal declined and the reserved balance was released." : "Manual withdrawal recorded as sent." });
      close();
      await withdrawals.reload();
    } catch (e) { setMessage({ kind: "error", text: errMsg(e) }); }
    finally { setBusy(false); }
  };

  return <div>
    <PageHeader eyebrow="BEP20 USDT custody service" title="Withdrawal operations" sub="Review requests and record admin-managed withdrawals. This application never signs or broadcasts transactions." />
    {message ? <div className="mb-4"><Alert kind={message.kind}>{message.text}</Alert></div> : null}
    {config.loading ? <Loading rows={2} /> : config.error ? <Alert>{config.error}</Alert> : config.data ? <>
      <div className="mb-3 flex justify-end"><button className="admin-btn" onClick={() => void config.reload()} disabled={config.loading}>{config.loading ? "Refreshing…" : "Refresh custody status"}</button></div>
      <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <Kpi label="Network" value={config.data.immutable.network} hint={config.data.immutable.asset} tone="mint" />
      <Kpi label="Custody service" value={config.data.immutable.custodyProvider} hint="Private keys are never shown here" />
      <Kpi label="Deposits" value={config.data.policy.depositsEnabled ? "Enabled" : "Disabled"} hint="Service policy" tone={config.data.policy.depositsEnabled ? "gold" : "danger"} />
      <Kpi label="Withdrawals" value={config.data.policy.withdrawalsEnabled ? "Enabled" : "Disabled"} hint={config.data.policy.requireManualApproval ? "Admin approval required" : "Review policy"} tone={config.data.policy.withdrawalsEnabled ? "gold" : "danger"} />
      </div>
      <Panel title="Custody readiness" sub="Status-only information from the custody boundary. No signing, export, sweep, or funding action is available in this web app.">
        <div className="grid gap-3 md:grid-cols-2"><CheckRow label="Custody provider" check={config.data.custody} /><CheckRow label="Signing" check={config.data.signing} /><CheckRow label="Sweep" check={config.data.sweep} /><CheckRow label="Gas funding" check={config.data.gasFunding} address={config.data.gasFunding?.address} /><CheckRow label="Master wallet store" check={config.data.masterWalletStore} /><CheckRow label="Master export" check={config.data.masterExport} /></div>
        <div className="mt-4 space-y-2"><Alert kind="info">The encrypted master wallet store is protected. Private keys are never displayed in the web app. Export remains unavailable until a separate authenticated broker and 2FA/passkey verification are configured.</Alert><Alert kind="warn">Gas funding uses a derived public address from the encrypted master; it is disabled by default and requires explicit approval plus signing controls.</Alert>{config.data.missingPrerequisites?.length ? <Alert kind="warn"><span className="font-medium">Overall missing prerequisites:</span> {config.data.missingPrerequisites.join("; ")}</Alert> : null}</div>
      </Panel>
    </> : null}
    <Panel title="Withdrawal queue" sub="Approve or decline pending requests. After approval, send funds through your separately controlled treasury process and record the result here. Transaction ID and note are optional; never paste a seed phrase or private key.">
      {withdrawals.loading ? <Loading /> : withdrawals.error ? <Alert>{withdrawals.error}</Alert> : !withdrawals.data?.items.length ? <Empty>No withdrawal requests require review.</Empty> : <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="text-xs uppercase tracking-wide text-muted"><tr><th className="pb-3">User</th><th className="pb-3">Amount</th><th className="pb-3">Destination</th><th className="pb-3">Status</th><th className="pb-3" /></tr></thead><tbody>{withdrawals.data.items.map((w) => <tr key={w.id} className="border-t border-white/[0.06]"><td className="py-3 font-mono text-xs">{w.userId}</td><td className="py-3">{w.amount} USDT</td><td className="max-w-[220px] truncate py-3 font-mono text-xs">{w.destination}</td><td className="py-3"><Tag value={w.status} /></td><td className="py-3 text-right"><button className="admin-btn" onClick={() => { setSelected(w); setTxId(w.txHash ?? ""); setNote(""); setMessage(null); }}>Review</button></td></tr>)}</tbody></table></div>}
    </Panel>
    {selected ? (
      <div className="fixed inset-0 z-40 flex items-center justify-center p-4">
        <div className="absolute inset-0 bg-black/70" onClick={() => !busy && close()} />
        <div className="relative w-full max-w-lg rounded-lg border border-white/10 bg-deep p-6">
          <h2 className="text-lg font-semibold">Admin-managed BEP20 USDT withdrawal</h2>
          <p className="mt-1 text-sm text-muted">{selected.amount} USDT to <span className="break-all font-mono text-xs">{selected.destination}</span></p>
          <div className="mt-5 space-y-4">
            <Field label="Transaction ID (optional)" hint="Add the BEP20 transaction ID if one is available. It is not required to approve, decline, or record a manual send.">
              <input className="admin-input" value={txId} onChange={(e) => setTxId(e.target.value)} placeholder="Optional transaction ID" />
            </Field>
            <Field label="Admin note (optional)" hint="Record a transfer reference, review reason, or other operational note.">
              <textarea className="admin-input min-h-20" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional note" />
            </Field>
            {selected.status === "PENDING" ? <Alert kind="info">Approval only changes the request status. It does not initiate a transfer.</Alert> : null}
            {selected.status === "APPROVED" ? <Alert kind="warn">Confirm the separate manual transfer before recording this request as sent.</Alert> : null}
          </div>
          <div className="mt-5 flex flex-wrap justify-between gap-2">
            <button className="admin-btn-danger" disabled={busy || (selected.status !== "PENDING" && selected.status !== "APPROVED")} onClick={() => void action("reject")}>Decline</button>
            <div className="flex gap-2">
              {selected.status === "PENDING" ? <button className="admin-btn-primary" disabled={busy} onClick={() => void action("approve")}>{busy ? "Saving…" : "Approve"}</button> : null}
              {selected.status === "APPROVED" ? <button className="admin-btn-primary" disabled={busy} onClick={() => void action("sent")}>{busy ? "Saving…" : "Mark manually sent"}</button> : null}
            </div>
          </div>
        </div>
      </div>
    ) : null}
  </div>;
}
