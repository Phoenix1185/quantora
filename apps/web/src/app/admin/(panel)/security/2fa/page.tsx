"use client";
import { useState } from "react";
import { api } from "@/lib/client";
import { Alert, Field, PageHeader, Panel } from "@/components/admin/ui";

export default function TwoFactorPage() {
  const [secret, setSecret] = useState<string | null>(null), [uri, setUri] = useState<string | null>(null), [codes, setCodes] = useState<string[]>([]), [code, setCode] = useState(""), [msg, setMsg] = useState("");
  const begin = async () => { const r = await api<{ secret: string; otpauth: string; recoveryCodes: string[] }>("/api/admin/security/2fa", { method: "POST", body: { action: "begin" } }); setSecret(r.secret); setUri(r.otpauth); setCodes(r.recoveryCodes); };
  const enable = async () => { await api("/api/admin/security/2fa", { method: "POST", body: { action: "enable", code } }); setMsg("2FA enabled. Store your recovery codes securely."); };
  return <><PageHeader eyebrow="Security" title="Two-factor authentication" sub="Protect password changes with an authenticator app or one-time recovery code." /><Panel title="Authenticator app"><div className="space-y-3">{!secret ? <button className="admin-btn-primary" onClick={() => void begin()}>Set up 2FA</button> : <><p className="text-sm text-muted">Add QUANTORA to your authenticator app using this secret:</p><code className="block rounded bg-black/30 p-3 text-sm">{secret}</code><p className="break-all text-xs text-muted">{uri}</p><Field label="Authenticator code"><input className="admin-input" inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value)} /></Field><button className="admin-btn-primary" onClick={() => void enable()}>Verify and enable</button><p className="text-sm text-mint">{msg}</p><div className="rounded border border-warning/30 p-3 text-xs"><p className="mb-2 font-semibold">Recovery codes — save these now</p><code>{codes.join(" · ")}</code></div></>}</div></Panel></>;
}
