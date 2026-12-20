"use client";

import { useState } from "react";
import { api } from "@/lib/client";
import { useApi, errMsg } from "@/components/admin/hooks";
import { Alert, Empty, Field, Kpi, Loading, PageHeader, Panel, Tag } from "@/components/admin/ui";

type Withdrawal = { id: string; userId: string; amount: string; destination: string; network: string; status: string; createdAt: string; txHash?: string | null };
type Config = { policy: { depositsEnabled: boolean; withdrawalsEnabled: boolean; requireManualApproval: boolean; fraudHoldEnabled: boolean }; immutable: { network: string; asset: string; rpcConfigured: boolean; custodyProvider: string } };
function toAtomic(value: string): string { const [whole, fraction = ""] = value.split("."); return `${BigInt(whole || "0") * 1000000000000000000n + BigInt((fraction + "000000000000000000").slice(0, 18))}`; }

export default function WalletAdminPage() {
  const config = useApi<Config>("/api/admin/wallet");
  const withdrawals = useApi<{ items: Withdrawal[] }>("/api/admin/withdrawals");
  const [selected, setSelected] = useState<Withdrawal | null>(null);
  const [hash, setHash] = useState("");
  const [note, setNote] = useState("");
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [verified, setVerified] = useState(false);
  const [busy, setBusy] = useState(false);

  const verify = async () => {
    if (!selected || !hash.trim()) return;
    setBusy(true); setMessage(null);
    try {
      await api("/api/admin/wallet", { method: "POST", body: { action: "verify", withdrawalId: selected.id, transactionHash: hash.trim(), destination: selected.destination, amountAtomic: toAtomic(selected.amount) } });
      setVerified(true); setMessage({ kind: "ok", text: "On-chain BEP20 USDT transfer verified. It is safe to record the manual approval." });
    } catch (e) { setMessage({ kind: "error", text: errMsg(e) }); }
    finally { setBusy(false); }
  };
  const approve = async () => {
    if (!selected) return;
    setBusy(true); setMessage(null);
    try {
      await api(`/api/admin/withdrawals/${selected.id}`, { method: "POST", body: { action: "approve", reason: note.trim() || undefined, idempotencyKey: `wallet-approve:${selected.id}:${Date.now()}` } });
      setMessage({ kind: "ok", text: "Withdrawal approved for manual transfer. The custody wallet did not sign or broadcast anything." });
      setSelected(null); setVerified(false); setHash(""); setNote(""); withdrawals.reload();
    } catch (e) { setMessage({ kind: "error", text: errMsg(e) }); }
    finally { setBusy(false); }
  };
  const markSent = async () => {
    if (!selected || !verified || !hash.trim()) return;
    setBusy(true); setMessage(null);
    try {
      await api(`/api/admin/withdrawals/${selected.id}`, { method: "POST", body: { action: "sent", txHash: hash.trim(), reason: note.trim() || undefined, idempotencyKey: `wallet-sent:${selected.id}:${hash.trim()}` } });
      setMessage({ kind: "ok", text: "Manual withdrawal recorded as sent. No wallet signing or broadcast was performed." });
      setSelected(null); setVerified(false); setHash(""); setNote(""); withdrawals.reload();
    } catch (e) { setMessage({ kind: "error", text: errMsg(e) }); }
    finally { setBusy(false); }
  };
  const decline = async () => {
    if (!selected) return;
    const reason = window.prompt("Reason for declining this withdrawal");
    if (!reason) return;
    setBusy(true);
    try { await api(`/api/admin/withdrawals/${selected.id}`, { method: "POST", body: { action: "reject", reason, idempotencyKey: `wallet-decline:${selected.id}:${Date.now()}` } }); setSelected(null); setNote(""); withdrawals.reload(); }
    catch (e) { setMessage({ kind: "error", text: errMsg(e) }); }
    finally { setBusy(false); }
  };

  return <div>
    <PageHeader eyebrow="Wallet / custody" title="Wallet admin centre" sub="BEP20 USDT custody controls and manual withdrawal verification. Signing, broadcasting, and production activation remain disabled." />
    {message ? <div className="mb-4"><Alert kind={message.kind}>{message.text}</Alert></div> : null}
    {config.loading ? <Loading rows={2} /> : config.error ? <Alert>{config.error}</Alert> : config.data ? <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <Kpi label="Network" value={config.data.immutable.network} hint={config.data.immutable.asset} tone="mint" />
      <Kpi label="Custody provider" value={config.data.immutable.custodyProvider} hint="Private keys never shown here" />
      <Kpi label="Deposits" value={config.data.policy.depositsEnabled ? "Enabled" : "Disabled"} hint="Production test lock" tone={config.data.policy.depositsEnabled ? "gold" : "danger"} />
      <Kpi label="Withdrawals" value={config.data.policy.withdrawalsEnabled ? "Enabled" : "Disabled"} hint={config.data.policy.requireManualApproval ? "Manual approval required" : "Review policy"} tone={config.data.policy.withdrawalsEnabled ? "gold" : "danger"} />
    </div> : null}
    <Panel title="Withdrawal verification queue" sub="Review fraud checks in QUANTORA, then verify the exact on-chain transfer before recording it. Never paste a seed phrase or private key.">
      {withdrawals.loading ? <Loading /> : withdrawals.error ? <Alert>{withdrawals.error}</Alert> : !withdrawals.data?.items.length ? <Empty>No withdrawal requests require review.</Empty> : <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="text-xs uppercase tracking-wide text-muted"><tr><th className="pb-3">User</th><th className="pb-3">Amount</th><th className="pb-3">Destination</th><th className="pb-3">Status</th><th className="pb-3" /></tr></thead><tbody>{withdrawals.data.items.map((w) => <tr key={w.id} className="border-t border-white/[0.06]"><td className="py-3 font-mono text-xs">{w.userId}</td><td className="py-3">{w.amount} USDT</td><td className="max-w-[220px] truncate py-3 font-mono text-xs">{w.destination}</td><td className="py-3"><Tag value={w.status} /></td><td className="py-3 text-right"><button className="admin-btn" onClick={() => { setSelected(w); setVerified(false); setHash(w.txHash ?? ""); setNote(""); setMessage(null); }}>Review</button></td></tr>)}</tbody></table></div>}
    </Panel>
    {selected ? <div className="fixed inset-0 z-40 flex items-center justify-center p-4"><div className="absolute inset-0 bg-black/70" onClick={() => !busy && setSelected(null)} /><div className="relative w-full max-w-lg rounded-lg border border-white/10 bg-deep p-6"><h2 className="text-lg font-semibold">Manual BEP20 USDT withdrawal</h2><p className="mt-1 text-sm text-muted">{selected.amount} USDT to <span className="break-all font-mono text-xs">{selected.destination}</span></p><div className="mt-5 space-y-4"><Field label="Admin note (optional)" hint="Use this for the manual transfer reference or transaction ID."><input className="admin-input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional note or transaction ID" /></Field>{selected.status === "PENDING" ? <Alert kind="warn">Copy the destination, send the funds from your separate treasury wallet, then approve or decline this request. This service never signs or broadcasts.</Alert> : <><Field label="BEP20 transaction hash" hint="Optional note above is retained, but the transaction hash is required to reconcile the manual transfer on-chain."><input className="admin-input" value={hash} onChange={(e) => { setHash(e.target.value); setVerified(false); }} placeholder="0x…" /></Field>{verified ? <Alert kind="ok">Verified successfully. You may now record the manual transfer.</Alert> : <Alert kind="warn">Verify the transfer after sending from the treasury wallet.</Alert>}</>}<div className="flex flex-wrap justify-between gap-2"><button className="admin-btn-danger" disabled={busy} onClick={decline}>Decline</button><div className="flex gap-2">{selected.status === "PENDING" ? <button className="admin-btn-primary" disabled={busy} onClick={approve}>Approve manual transfer</button> : <><button className="admin-btn" disabled={busy || !hash.trim()} onClick={verify}>{busy ? "Checking…" : "Verify on-chain"}</button><button className="admin-btn-primary" disabled={busy || !verified} onClick={markSent}>Record sent</button></>}</div></div></div></div></div> : null}
  </div>;
}
