"use client";

import { useState } from "react";
import { api, fmtDate, qpts } from "@/lib/client";
import { errMsg, useApi } from "@/components/admin/hooks";
import { Alert, Empty, Field, Loading, Modal, PageHeader, Tag, Toggle } from "@/components/admin/ui";

interface Gift {
  id: string;
  title: string;
  description: string | null;
  kind: string;
  reward: string;
  code: string | null;
  startsAt: string | null;
  endsAt: string | null;
  totalBudget: string | null;
  claimedPoints: string;
  claimedCount: number;
  perUserLimit: number;
  isActive: boolean;
  isSystem: boolean;
  createdAt: string;
  budgetLeft: string | null;
  isOpen: boolean;
  codeMasked: string | null;
}

interface Form {
  title: string;
  description: string;
  kind: "PROMO" | "CAMPAIGN";
  reward: string;
  code: string;
  startsAt: string;
  endsAt: string;
  totalBudget: string;
  perUserLimit: string;
  isActive: boolean;
}
const empty: Form = { title: "", description: "", kind: "PROMO", reward: "50", code: "", startsAt: "", endsAt: "", totalBudget: "", perUserLimit: "1", isActive: true };

function toLocal(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function GiftForm({ editing, onDone, onClose }: { editing: Gift | null; onDone: (msg: string) => void; onClose: () => void }) {
  const [f, setF] = useState<Form>(() =>
    editing
      ? { title: editing.title, description: editing.description ?? "", kind: editing.kind === "PROMO" ? "PROMO" : "CAMPAIGN", reward: qpts(editing.reward), code: editing.code ?? "", startsAt: toLocal(editing.startsAt), endsAt: toLocal(editing.endsAt), totalBudget: editing.totalBudget === null ? "" : qpts(editing.totalBudget), perUserLimit: String(editing.perUserLimit), isActive: editing.isActive }
      : empty
  );
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((s) => ({ ...s, [k]: v }));

  const submit = async () => {
    setBusy(true);
    setErr(null);
    const body = {
      title: f.title,
      description: f.description.trim() || null,
      kind: f.kind,
      reward: Number(f.reward),
      code: f.kind === "PROMO" ? f.code.trim() : null,
      startsAt: f.startsAt ? new Date(f.startsAt).toISOString() : null,
      endsAt: f.endsAt ? new Date(f.endsAt).toISOString() : null,
      totalBudget: f.totalBudget ? Number(f.totalBudget) : null,
      perUserLimit: Number(f.perUserLimit || 1),
      isActive: f.isActive,
    };
    try {
      if (editing) await api(`/api/admin/gifts/${editing.id}`, { method: "PATCH", body });
      else await api("/api/admin/gifts", { method: "POST", body });
      onDone(editing ? "Gift updated." : "Gift created.");
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open title={editing ? "Edit gift" : "New gift"} onClose={onClose} footer={<><button className="admin-btn" onClick={onClose}>Cancel</button><button className="admin-btn-primary" disabled={busy || f.title.trim().length < 3} onClick={submit}>{busy ? "Saving…" : editing ? "Save" : "Create"}</button></>}>
      <div className="space-y-3">
        {err ? <Alert kind="error">{err}</Alert> : null}
        <Field label="Title"><input className="admin-input" value={f.title} onChange={(e) => set("title", e.target.value)} maxLength={120} /></Field>
        <Field label="Description"><textarea className="admin-input" rows={2} value={f.description} onChange={(e) => set("description", e.target.value)} maxLength={1000} /></Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Type">
            <select className="admin-input" value={f.kind} onChange={(e) => set("kind", e.target.value as Form["kind"])}>
              <option value="PROMO">Promo code (members enter a code)</option>
              <option value="CAMPAIGN">Campaign (one-tap claim)</option>
            </select>
          </Field>
          <Field label="Reward (QUANT)"><input className="admin-input" inputMode="decimal" step="0.001" value={f.reward} onChange={(e) => set("reward", e.target.value.replace(/[^0-9.]/g, ""))} /></Field>
        </div>
        {f.kind === "PROMO" ? <Field label="Promo code" hint="3–32 letters, digits, - or _. Stored hashed for matching; unique."><input className="admin-input font-mono uppercase" value={f.code} onChange={(e) => set("code", e.target.value)} /></Field> : null}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Starts (optional)"><input type="datetime-local" className="admin-input" value={f.startsAt} onChange={(e) => set("startsAt", e.target.value)} /></Field>
          <Field label="Ends (optional)"><input type="datetime-local" className="admin-input" value={f.endsAt} onChange={(e) => set("endsAt", e.target.value)} /></Field>
          <Field label="Total budget (QUANT, optional)"><input className="admin-input" inputMode="decimal" step="0.001" value={f.totalBudget} onChange={(e) => set("totalBudget", e.target.value.replace(/[^0-9.]/g, ""))} /></Field>
          <Field label="Per-member limit (1–100)"><input className="admin-input" inputMode="numeric" value={f.perUserLimit} onChange={(e) => set("perUserLimit", e.target.value.replace(/\D/g, ""))} /></Field>
        </div>
        <Toggle label="Active" hint="Inactive gifts are hidden from members" checked={f.isActive} onChange={(b) => set("isActive", b)} />
      </div>
    </Modal>
  );
}

export default function GiftsPage() {
  const { data, error, loading, reload } = useApi<{ items: Gift[] }>("/api/admin/gifts");
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<Gift | null>(null);
  const [msg, setMsg] = useState<{ k: "ok" | "error"; t: string } | null>(null);
  const toggle = async (g: Gift) => {
    setMsg(null);
    try {
      await api(`/api/admin/gifts/${g.id}`, { method: "PATCH", body: { isActive: !g.isActive } });
      setMsg({ k: "ok", t: g.isActive ? "Gift paused." : "Gift activated." });
      await reload();
    } catch (e) {
      setMsg({ k: "error", t: errMsg(e) });
    }
  };
  return (
    <>
      <PageHeader eyebrow="Engagement" title="Gifts" sub="Promo codes and campaigns hand out capped rewards. The daily and welcome gifts are managed in Settings." actions={<button className="admin-btn-primary" onClick={() => setCreating(true)}>New gift</button>} />
      {msg ? <div className="mb-4"><Alert kind={msg.k}>{msg.t}</Alert></div> : null}
      {error ? <Alert kind="error">{error}</Alert> : loading && !data ? <Loading /> : null}
      {data ? (
        data.items.length === 0 ? <Empty>No gift campaigns yet.</Empty> : (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {data.items.map((g) => (
              <div key={g.id} className="card flex flex-col p-5">
                <div className="mb-2 flex items-start justify-between gap-2">
                  <h3 className="font-semibold">{g.title}</h3>
                  <Tag value={g.isActive ? (g.isOpen ? "ACTIVE" : "SCHEDULED") : "PAUSED"} />
                </div>
                <p className="text-xs text-muted">{g.kind === "PROMO" ? "Promo code" : g.kind === "CAMPAIGN" ? "Campaign" : g.kind.toLowerCase()} {g.isSystem ? "· system" : ""}</p>
                {g.description ? <p className="mt-2 line-clamp-2 text-sm text-muted">{g.description}</p> : null}
                <p className="mt-3 font-display text-xl font-bold text-mint">+{qpts(g.reward)} <span className="text-xs font-normal text-muted">QUANT</span></p>
                <dl className="mt-3 grid grid-cols-2 gap-2 text-xs text-muted">
                  <div><dt>Claimed</dt><dd className="text-sm text-text">{g.claimedCount}</dd></div>
                  <div><dt>QUANT paid</dt><dd className="text-sm text-text">{qpts(g.claimedPoints)}</dd></div>
                  <div><dt>QUANT budget left</dt><dd className="text-sm text-text">{g.budgetLeft === null ? "No cap" : qpts(g.budgetLeft)}</dd></div>
                  <div><dt>Per member</dt><dd className="text-sm text-text">{g.perUserLimit}</dd></div>
                  <div className="col-span-2"><dt>Window</dt><dd className="text-text">{g.startsAt ? fmtDate(g.startsAt, false) : "Any time"} → {g.endsAt ? fmtDate(g.endsAt, false) : "No end"}</dd></div>
                </dl>
                <div className="mt-4 flex gap-2 border-t border-white/[0.06] pt-4">
                  {g.isSystem ? <span className="text-xs text-muted">Managed in Settings</span> : (
                    <>
                      <button className="admin-btn" onClick={() => setEditing(g)}>Edit</button>
                      <button className="admin-btn" onClick={() => toggle(g)}>{g.isActive ? "Pause" : "Activate"}</button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        )
      ) : null}
      {creating ? <GiftForm editing={null} onDone={(m) => { setCreating(false); setMsg({ k: "ok", t: m }); void reload(); }} onClose={() => setCreating(false)} /> : null}
      {editing ? <GiftForm key={editing.id} editing={editing} onDone={(m) => { setEditing(null); setMsg({ k: "ok", t: m }); void reload(); }} onClose={() => setEditing(null)} /> : null}
    </>
  );
}
