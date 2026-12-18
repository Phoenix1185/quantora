"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { api } from "@/lib/client";
import { errMsg } from "@/components/admin/hooks";
import { Alert } from "@/components/admin/ui";

export default function AdminLoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      await api("/api/admin/login", { method: "POST", body: { email, password } });
      router.push("/admin");
      router.refresh();
    } catch (ex) {
      setErr(errMsg(ex));
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-dvh items-center justify-center bg-ink px-4 py-10 text-text">
      <div className="w-full max-w-sm">
        <div className="mb-8 text-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/svg/logo.svg" alt="QUANTORA" className="mx-auto h-10 w-auto" />
          <p className="eyebrow mt-5">Staff access</p>
          <h1 className="mt-1 font-display text-2xl font-bold">Control centre</h1>
        </div>
        <form onSubmit={submit} className="card space-y-4 p-6">
          {err ? <Alert kind="error">{err}</Alert> : null}
          <label className="block">
            <span className="label">Email</span>
            <input className="admin-input" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
          <label className="block">
            <span className="label">Password</span>
            <input className="admin-input" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
          </label>
          <button className="admin-btn-primary w-full" disabled={busy || !email || !password}>
            {busy ? "Signing in…" : "Sign in"}
          </button>
          <p className="text-center text-xs text-muted">Staff accounts are managed by a Super Admin. Every action is logged.</p>
        </form>
        <p className="mt-6 text-center text-xs text-muted">
          <a href="/" className="text-mint hover:underline">
            ← Back to the app
          </a>
        </p>
      </div>
    </div>
  );
}
