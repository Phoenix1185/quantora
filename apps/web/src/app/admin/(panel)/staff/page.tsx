"use client";

import { useState } from "react";
import { api, fmtDate, timeAgo } from "@/lib/client";
import { errMsg, useApi } from "@/components/admin/hooks";
import { Alert, Empty, Field, Loading, Modal, PageHeader, Tag } from "@/components/admin/ui";

const ROLES = [
  ["SUPER_ADMIN", "Super Admin — full access"],
  ["TASK_MANAGER", "Task manager — tasks, reviews, users (read)"],
  ["MARKETING", "Marketing — broadcasts, gifts, referrals, reports"],
  ["SUPPORT", "Support — inbox and user lookup"],
  ["ANALYST", "Analyst — read-only reports, tasks, audit"],
];
const ROLE_HINT: Record<string, string> = Object.fromEntries(ROLES);
interface Staff {
  id: string;
  email: string;
  name: string;
  role: string;
  isActive: boolean;
  telegramId: string | null;
  lastLoginAt: string | null;
  createdAt: string;
}

function StaffForm({ editing, onDone, onClose }: { editing: Staff | null; onDone: (m: string) => void; onClose: () => void }) {
  const [f, setF] = useState({ name: editing?.name ?? "", email: editing?.email ?? "", role: editing?.role ?? "SUPPORT", password: "", telegramId: editing?.telegramId ?? "" });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof typeof f>(k: K, v: string) => setF((s) => ({ ...s, [k]: v }));

  const submit = async () => {
    setBusy(true);
    setErr(null);
    try {
      const tg = f.telegramId.trim();
      if (editing) {
        const body: Record<string, unknown> = { name: f.name, role: f.role, telegramId: tg || null };
        if (f.password) body.password = f.password;
        await api(`/api/admin/staff/${editing.id}`, { method: "PATCH", body });
      } else {
        await api("/api/admin/staff", { method: "POST", body: { name: f.name, email: f.email, role: f.role, password: f.password, telegramId: tg || null } });
      }
      onDone(editing ? "Staff member updated." : "Staff member created.");
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  };
  const pwOk = !editing || f.password === "" ? !editing ? f.password.length >= 10 : true : f.password.length >= 10;

  return (
    <Modal open title={editing ? "Edit staff member" : "New staff member"} onClose={onClose} footer={<><button className="admin-btn" onClick={onClose}>Cancel</button><button className="admin-btn-primary" disabled={busy || f.name.trim().length < 2 || !pwOk || (!editing && !/^\S+@\S+\.\S+$/.test(f.email))} onClick={submit}>{busy ? "Saving…" : "Save"}</button></>}>
      <div className="space-y-3">
        {err ? <Alert kind="error">{err}</Alert> : null}
        <Field label="Name"><input className="admin-input" value={f.name} onChange={(e) => set("name", e.target.value)} maxLength={80} /></Field>
        {!editing ? <Field label="Email"><input className="admin-input" type="email" value={f.email} onChange={(e) => set("email", e.target.value)} autoComplete="off" /></Field> : null}
        <Field label="Role" hint={ROLE_HINT[f.role]}>
          <select className="admin-input" value={f.role} onChange={(e) => set("role", e.target.value)}>
            {ROLES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </Field>
        <Field label={editing ? "New password (leave blank to keep current)" : "Initial password"} hint="At least 10 characters, letters and numbers. Changing a password signs the person out everywhere.">
          <input className="admin-input" type="password" value={f.password} onChange={(e) => set("password", e.target.value)} autoComplete="new-password" />
        </Field>
        <Field label="Telegram ID (optional, for test broadcasts)"><input className="admin-input font-mono" value={f.telegramId} onChange={(e) => set("telegramId", e.target.value.replace(/\D/g, ""))} /></Field>
      </div>
    </Modal>
  );
}

export default function StaffPage() {
  const { data, error, loading, reload } = useApi<{ items: Staff[] }>("/api/admin/staff");
  const [editing, setEditing] = useState<Staff | null | "new">(null);
  const [msg, setMsg] = useState<{ k: "ok" | "error"; t: string } | null>(null);
  const toggle = async (s: Staff) => {
    try {
      await api(`/api/admin/staff/${s.id}`, { method: "PATCH", body: { isActive: !s.isActive } });
      setMsg({ k: "ok", t: s.isActive ? "Account deactivated." : "Account reactivated." });
      await reload();
    } catch (e) {
      setMsg({ k: "error", t: errMsg(e) });
    }
  };
  return (
    <>
      <PageHeader eyebrow="Governance" title="Staff & roles" sub="Staff accounts sign in with email and password. Roles are fixed permission sets; at least one active Super Admin must remain." actions={<button className="admin-btn-primary" onClick={() => setEditing("new")}>Add staff</button>} />
      {msg ? <div className="mb-4"><Alert kind={msg.k}>{msg.t}</Alert></div> : null}
      {error ? <Alert kind="error">{error}</Alert> : loading && !data ? <Loading /> : null}
      {data ? (
        data.items.length === 0 ? <Empty>No staff accounts.</Empty> : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Name</th><th>Role</th><th className="hidden md:table-cell">Telegram ID</th><th>Status</th><th className="hidden md:table-cell">Last login</th><th /></tr></thead>
              <tbody>
                {data.items.map((s) => (
                  <tr key={s.id}>
                    <td><p className="font-medium">{s.name}</p><p className="text-xs text-muted">{s.email}</p></td>
                    <td><span className="badge bg-white/10 text-muted">{s.role.replace("_", " ").toLowerCase()}</span></td>
                    <td className="hidden font-mono text-xs md:table-cell">{s.telegramId ?? "—"}</td>
                    <td><Tag value={s.isActive ? "ACTIVE" : "CANCELLED"} /></td>
                    <td className="hidden text-xs text-muted md:table-cell">{s.lastLoginAt ? timeAgo(s.lastLoginAt) : "never"} <span className="block">{fmtDate(s.createdAt, false)}</span></td>
                    <td className="text-right">
                      <button className="admin-btn" onClick={() => setEditing(s)}>Edit</button>{" "}
                      {s.isActive ? <button className="admin-btn-danger" onClick={() => toggle(s)}>Deactivate</button> : <button className="admin-btn" onClick={() => toggle(s)}>Reactivate</button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : null}
      {editing ? <StaffForm editing={editing === "new" ? null : editing} onDone={(m) => { setEditing(null); setMsg({ k: "ok", t: m }); void reload(); }} onClose={() => setEditing(null)} /> : null}
    </>
  );
}
