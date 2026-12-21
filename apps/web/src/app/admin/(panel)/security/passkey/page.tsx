"use client";

import { startRegistration } from "@simplewebauthn/browser";
import { useEffect, useState } from "react";
import { PageHeader, Panel, Alert } from "@/components/admin/ui";
import { api, fmtDate } from "@/lib/client";
import { errMsg } from "@/components/admin/hooks";

type Passkey = { id: string; name: string | null; createdAt: string; lastUsedAt: string | null };
type PasskeyState = { configured: boolean; passkeys: Passkey[] };

export default function PasskeyPage() {
  const [state, setState] = useState<PasskeyState | null>(null);
  const [name, setName] = useState("This device");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = async () => setState(await api<PasskeyState>("/api/admin/security/passkey"));
  useEffect(() => { load().catch((e) => setError(errMsg(e))); }, []);

  const register = async () => {
    setBusy(true); setError(null); setMessage(null);
    try {
      if (!window.PublicKeyCredential || !navigator.credentials) throw new Error("This browser does not support passkeys. Use a current Chrome, Safari, Edge, or Firefox browser over HTTPS.");
      if (!code.trim()) throw new Error("Enter your current 2FA code or an unused recovery code.");
      const started = await api<{ challengeId: string; options: Parameters<typeof startRegistration>[0]["optionsJSON"] }>("/api/admin/security/passkey", { method: "POST", body: { action: "register-options" } });
      const response = await startRegistration({ optionsJSON: started.options });
      await api("/api/admin/security/passkey", { method: "POST", body: { action: "register", challengeId: started.challengeId, response, name, secondFactorCode: code } });
      setCode(""); setMessage("Passkey registered successfully."); await load();
    } catch (e) { setError(errMsg(e)); }
    finally { setBusy(false); }
  };

  const remove = async (id: string) => {
    if (!window.confirm("Remove this passkey? You will need another passkey, your password, or verified 2FA recovery to sign in.")) return;
    const removalCode = window.prompt("Enter your current 2FA code or an unused recovery code:");
    if (!removalCode) return;
    setBusy(true); setError(null); setMessage(null);
    try { await api("/api/admin/security/passkey", { method: "POST", body: { action: "remove", id, secondFactorCode: removalCode } }); setMessage("Passkey removed."); await load(); }
    catch (e) { setError(errMsg(e)); }
    finally { setBusy(false); }
  };

  return <>
    <PageHeader eyebrow="Security" title="Passkeys" sub="Use device-bound credentials for secure staff sign-in. Every registration and removal is logged." />
    {error ? <Alert kind="error">{error}</Alert> : null}
    {message ? <Alert kind="ok">{message}</Alert> : null}
    <Panel title="Passkey management">
      {!state ? <p className="text-sm text-muted">Loading passkey settings…</p> : !state.configured ? <Alert kind="error">Passkey enrollment is not available because the production WebAuthn origin is not configured.</Alert> : <div className="space-y-6">
        <div className="rounded-xl border border-line bg-panel/40 p-4 text-sm text-muted">Registration uses HTTPS origin validation, a one-time server challenge, required authenticator user verification, and replay-safe credential counters. Your 2FA code or recovery code is required before a new credential is saved.</div>
        <div className="grid gap-3 md:grid-cols-[1fr_1fr_auto] md:items-end">
          <label><span className="label">Passkey name</span><input className="admin-input" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="Work laptop" /></label>
          <label><span className="label">2FA or recovery code</span><input className="admin-input" value={code} onChange={(e) => setCode(e.target.value)} autoComplete="one-time-code" inputMode="text" placeholder="Required to register" /></label>
          <button className="admin-btn-primary" disabled={busy || !name.trim() || !code.trim()} onClick={register}>{busy ? "Waiting for device…" : "Register passkey"}</button>
        </div>
        <div className="space-y-3"><h3 className="font-semibold">Registered devices</h3>{state.passkeys.length === 0 ? <p className="text-sm text-muted">No passkeys registered yet.</p> : state.passkeys.map((p) => <div key={p.id} className="flex flex-col gap-3 rounded-xl border border-line p-4 sm:flex-row sm:items-center sm:justify-between"><div><p className="font-medium">{p.name || "Unnamed passkey"}</p><p className="text-xs text-muted">Added {fmtDate(p.createdAt)} · Last used {fmtDate(p.lastUsedAt)}</p></div><button className="admin-btn-ghost text-red-300" disabled={busy} onClick={() => remove(p.id)}>Remove</button></div>)}</div>
      </div>}
    </Panel>
  </>;
}
