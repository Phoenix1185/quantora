"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/client";
import { Alert, Field, PageHeader, Panel } from "@/components/admin/ui";
import { errMsg } from "@/components/admin/hooks";

type TwoFactorState = { enabled: boolean; hasSecret: boolean; recoveryCodesRemaining: number };

export default function TwoFactorPage() {
  const [state, setState] = useState<TwoFactorState | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const [uri, setUri] = useState<string | null>(null);
  const [codes, setCodes] = useState<string[]>([]);
  const [code, setCode] = useState("");
  const [msg, setMsg] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = async () => setState(await api<TwoFactorState>("/api/admin/security/2fa"));
  useEffect(() => { load().catch((e) => setError(errMsg(e))); }, []);

  const begin = async () => {
    setBusy(true); setError(null); setMsg("");
    try {
      const r = await api<{ secret: string; otpauth: string; recoveryCodes: string[] }>("/api/admin/security/2fa", { method: "POST", body: { action: "begin" } });
      setSecret(r.secret); setUri(r.otpauth); setCodes(r.recoveryCodes); await load();
    } catch (e) { setError(errMsg(e)); }
    finally { setBusy(false); }
  };

  const enable = async () => {
    setBusy(true); setError(null); setMsg("");
    try {
      await api("/api/admin/security/2fa", { method: "POST", body: { action: "enable", code } });
      setCode(""); setSecret(null); setUri(null); setCodes([]); setMsg("2FA enabled. Store your recovery codes securely."); await load();
    } catch (e) { setError(errMsg(e)); }
    finally { setBusy(false); }
  };

  return <>
    <PageHeader eyebrow="Security" title="Two-factor authentication" sub="Protect password changes with an authenticator app or one-time recovery code." />
    {error ? <Alert kind="error">{error}</Alert> : null}
    {msg ? <Alert kind="ok">{msg}</Alert> : null}
    <Panel title="Authenticator app">
      {!state ? <p className="text-sm text-muted">Loading 2FA status…</p> : state.enabled ? <div className="space-y-3"><Alert kind="ok">Two-factor authentication is enabled for this admin account.</Alert><p className="text-sm text-muted">Recovery codes remaining: <strong>{state.recoveryCodesRemaining}</strong>. Use an unused recovery code if you lose access to your authenticator app.</p></div> : <div className="space-y-3">
        {state.hasSecret && !secret ? <Alert kind="warn">2FA setup was started but has not been verified. Start setup again to display a current secret, then enter the six-digit code from your authenticator app.</Alert> : null}
        {!secret ? <button className="admin-btn-primary" disabled={busy} onClick={() => void begin()}>{busy ? "Loading…" : state.hasSecret ? "Continue 2FA setup" : "Set up 2FA"}</button> : <>
          <p className="text-sm text-muted">Add QUANTORA to your authenticator app using this secret:</p>
          <code className="block rounded bg-black/30 p-3 text-sm">{secret}</code>
          <p className="break-all text-xs text-muted">{uri}</p>
          <Field label="Authenticator code"><input className="admin-input" inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} autoComplete="one-time-code" /></Field>
          <button className="admin-btn-primary" disabled={busy || code.length !== 6} onClick={() => void enable()}>{busy ? "Verifying…" : "Verify and enable"}</button>
          <div className="rounded border border-warning/30 p-3 text-xs"><p className="mb-2 font-semibold">Recovery codes — save these now</p><code>{codes.join(" · ")}</code></div>
        </>}
      </div>}
    </Panel>
  </>;
}
