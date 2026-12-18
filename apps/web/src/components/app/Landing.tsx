"use client";

import { useState } from "react";
import { BRAND } from "@/lib/brand";
import { api } from "@/lib/client";
import { openLink } from "@/lib/telegram";
import { Disclaimer, IconBot, IconExternal, IconFarm, IconGift, IconTasks, IconFriends, Spinner, useToast } from "./ui";

export function Landing({ demoMode, botUsername, onReady }: { demoMode: boolean; botUsername: string; onReady: () => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState("");

  async function startDemo() {
    setBusy(true);
    try {
      await api("/api/auth/demo", { body: { name: name.trim() || "Guest" } });
      onReady();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not start the demo", "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-[100dvh] w-full max-w-5xl flex-col px-5 pb-10 pt-6">
      <header className="flex items-center gap-3">
        <img src="/brand/svg/logo-mark.svg" alt={BRAND.name} width={40} height={40} className="h-10 w-10" />
        <div className="leading-tight">
          <p className="font-display text-base font-bold tracking-wide">{BRAND.name}</p>
          <p className="text-[10px] font-semibold uppercase tracking-[0.25em] text-mint">AI Agent</p>
        </div>
      </header>

      <section className="mt-8 grid items-center gap-10 lg:grid-cols-[1.1fr_1fr] lg:gap-14 lg:pt-10">
        <div>
          <p className="eyebrow mb-3">Telegram Mini App</p>
          <h1 className="text-4xl font-extrabold leading-[1.05] sm:text-5xl lg:text-6xl">
            Farm points with your <span className="bg-gradient-to-r from-mint via-mint to-violet bg-clip-text text-transparent">personal AI agent.</span>
          </h1>
          <p className="mt-5 max-w-lg text-base leading-relaxed text-muted">
            {BRAND.name} is a points-only companion for Telegram. Claim QUANT points as they accrue, complete simple tasks, invite friends and unlock gift
            drops. Your agent levels up as you grow. Everything is virtual and free.
          </p>

          <div className="mt-7 flex flex-col gap-3 sm:flex-row">
            <button className="btn-primary px-6 py-3.5 text-base" onClick={() => openLink(`https://t.me/${botUsername}`)}>
              <IconBot size={20} /> Open in Telegram <IconExternal size={16} />
            </button>
            {demoMode ? (
              <div className="flex gap-2">
                <input className="input max-w-[160px]" placeholder="Nickname" maxLength={16} value={name} onChange={(e) => setName(e.target.value)} aria-label="Demo nickname" />
                <button className="btn-ghost" onClick={startDemo} disabled={busy}>
                  {busy ? <Spinner size={16} /> : null} Try the demo
                </button>
              </div>
            ) : null}
          </div>
          <p className="mt-3 text-xs text-muted">The full experience runs inside the Telegram app at @{botUsername}.</p>
        </div>

        <div className="relative">
          <div className="pointer-events-none absolute -inset-6 rounded-[40px] bg-gradient-to-br from-violet/25 via-transparent to-mint/20 blur-2xl" aria-hidden />
          <img src="/brand/banner.png" alt="QUANTORA AI Agent" className="relative w-full rounded-lg border border-white/10 shadow-2xl" width={1600} height={600} />
          <div className="relative -mt-6 grid grid-cols-3 gap-2 px-3 sm:gap-3">
            {[
              { icon: <IconFarm size={20} />, label: "Farm points" },
              { icon: <IconTasks size={20} />, label: "Complete tasks" },
              { icon: <IconFriends size={20} />, label: "Invite friends" },
            ].map((f) => (
              <div key={f.label} className="card flex flex-col items-center gap-2 px-2 py-4 text-center">
                <span className="text-mint">{f.icon}</span>
                <span className="text-[11px] font-medium text-muted sm:text-xs">{f.label}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="mt-14 grid gap-4 sm:grid-cols-3">
        {[
          { t: "Accrue, then claim", b: "Your farm ticks up QUANT points every second. Claim them when ready, within a fair daily cap.", i: <IconFarm size={22} /> },
          { t: "Earn through tasks", b: "Join channels, visit links or show proof of work. Rewards land after checks by our team.", i: <IconTasks size={22} /> },
          { t: "Grow with friends", b: "Invite friends with your link. When they become active, you earn a small points bonus. No money involved.", i: <IconFriends size={22} /> },
        ].map((c) => (
          <div key={c.t} className="card p-5">
            <span className="text-mint">{c.i}</span>
            <h3 className="mt-3 font-semibold">{c.t}</h3>
            <p className="mt-1.5 text-sm leading-relaxed text-muted">{c.b}</p>
          </div>
        ))}
      </section>

      <section className="mt-8 flex items-center gap-3 rounded-lg border border-gold/20 bg-gold/[0.06] p-4">
        <IconGift size={26} className="shrink-0 text-gold" />
        <p className="text-sm">
          <span className="font-semibold text-gold">Free welcome gift.</span> New members get QUANT points as soon as they open the app. No purchase, ever.
        </p>
      </section>

      <footer className="mt-auto pt-12">
        <Disclaimer />
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
          <span>© {new Date().getFullYear()} {BRAND.name}</span>
          <a href="/admin" className="hover:text-text">Staff sign-in</a>
        </div>
      </footer>
    </main>
  );
}
