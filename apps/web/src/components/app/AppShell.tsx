"use client";

import { useCallback, useEffect, useState } from "react";
import { BRAND } from "@/lib/brand";
import { api, ApiError, pts } from "@/lib/client";
import { tg } from "@/lib/telegram";
import type { AppConfigPublic, Profile } from "@/lib/types";
import { AppProvider, useApp, type TabId } from "./appContext";
import { AccountSheet } from "./AccountView";
import { FarmView } from "./FarmView";
import { FriendsView } from "./FriendsView";
import { GiftsView } from "./GiftsView";
import { Landing } from "./Landing";
import { TasksView } from "./TasksView";
import { TradeView } from "./TradeView";
import { Avatar, IconBot, IconFarm, IconFriends, IconGift, IconInfo, IconTasks, IconTrade, Skeleton, useToast } from "./ui";

type Tab = TabId;
const TABS: { id: Tab; label: string; icon: typeof IconFarm; feature: keyof AppConfigPublic["features"] }[] = [
  { id: "farm", label: "Farm", icon: IconFarm, feature: "farm" },
  { id: "tasks", label: "Tasks", icon: IconTasks, feature: "tasks" },
  { id: "trade", label: "Trade", icon: IconTrade, feature: "trade" },
  { id: "friends", label: "Friends", icon: IconFriends, feature: "friends" },
  { id: "gifts", label: "Gifts", icon: IconGift, feature: "gifts" },
];

export function AppShell() {
  const [cfg, setCfg] = useState<AppConfigPublic | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [state, setState] = useState<"boot" | "anon" | "ready" | "error">("boot");
  const [err, setErr] = useState("");
  const [cfgError, setCfgError] = useState(false);
  const [nonce, setNonce] = useState(0);

  const boot = useCallback(async () => {
    setState("boot");
    try {
      let c = cfg;
      if (!c) {
        c = await api<AppConfigPublic>("/api/config");
        setCfg(c);
      }
      const w = tg();
      w?.ready();
      w?.expand();
      try {
        if (w?.isVersionAtLeast("6.1")) w.setHeaderColor(BRAND.colors.ink);
        if (w?.isVersionAtLeast("6.1")) w.setBackgroundColor(BRAND.colors.ink);
        if (w?.isVersionAtLeast("7.10")) w.setBottomBarColor?.(BRAND.colors.deep);
      } catch {
        /* older clients */
      }
      if (w?.initData) {
        const res = await api<{ profile: Profile }>("/api/auth/telegram", { body: { initData: w.initData } });
        setProfile(res.profile);
        setState("ready");
        return;
      }
      try {
        setProfile(await api<Profile>("/api/me"));
        setState("ready");
      } catch (e) {
        if (e instanceof ApiError && (e.status === 401 || e.status === 403)) setState("anon");
        else throw e;
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Something went wrong");
      setState("error");
    }
  }, [cfg]);

  useEffect(() => {
    void boot();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nonce]);

  useEffect(() => {
    const w = tg();
    if (w?.platform && w.platform !== "unknown") w.enableClosingConfirmation?.();
    document.documentElement.style.setProperty("--safe-bottom", "env(safe-area-inset-bottom, 0px)");
  }, []);

  if (!cfg && state === "error") {
    return (
      <div className="mx-auto flex min-h-[100dvh] max-w-md flex-col items-center justify-center gap-4 p-6 text-center">
        <IconInfo size={40} className="text-gold" />
        <h1 className="text-xl font-semibold">We couldn't reach the server</h1>
        <p className="text-sm text-muted">{err}</p>
        <button className="btn-primary" onClick={() => setNonce((n) => n + 1)}>
          Try again
        </button>
      </div>
    );
  }
  if (!cfg) {
    return (
      <div className="mx-auto flex min-h-[100dvh] max-w-xl flex-col gap-4 p-5">
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-56 w-full" />
        <Skeleton className="h-32 w-full" />
        {cfgError ? (
          <button className="btn-ghost" onClick={() => setNonce((n) => n + 1)}>
            Retry
          </button>
        ) : null}
      </div>
    );
  }

  if (state === "boot") {
    return (
      <div className="mx-auto flex min-h-[100dvh] max-w-xl flex-col items-center justify-center gap-4 p-6">
        <img src="/brand/svg/logo-mark.svg" alt="" width={72} height={72} className="animate-float" />
        <p className="eyebrow">Loading your agent…</p>
        <div className="w-full max-w-xs space-y-3">
          <Skeleton className="h-36 w-full" />
          <Skeleton className="h-20 w-full" />
        </div>
      </div>
    );
  }

  if (state === "error") {
    return (
      <div className="mx-auto flex min-h-[100dvh] max-w-xl flex-col items-center justify-center gap-4 p-6 text-center">
        <IconInfo size={40} className="text-gold" />
        <h1 className="text-xl font-semibold">We couldn't load QUANTORA</h1>
        <p className="max-w-sm text-sm text-muted">{err || "Please check your connection and try again."}</p>
        <button className="btn-primary" onClick={() => setNonce((n) => n + 1)}>
          Try again
        </button>
      </div>
    );
  }

  if (state === "anon" || !profile) {
    return <Landing demoMode={cfg.demoMode} botUsername={cfg.brand.botUsername} onReady={() => setNonce((n) => n + 1)} />;
  }

  return (
    <AppProvider profile={profile} cfg={cfg} go={(t) => window.dispatchEvent(new CustomEvent("q:tab", { detail: t }))}>
      <Shell />
    </AppProvider>
  );
}

function Shell() {
  const { profile, cfg } = useApp();
  const toast = useToast();
  const [tab, setTab] = useState<Tab>("farm");
  const [account, setAccount] = useState(false);

  useEffect(() => {
    const saved = localStorage.getItem("q_tab") as Tab | null;
    if (saved && TABS.some((t) => t.id === saved)) setTab(saved);
  }, []);
  useEffect(() => localStorage.setItem("q_tab", tab), [tab]);
  useEffect(() => {
    const onNav = (e: Event) => {
      const t = (e as CustomEvent).detail as Tab;
      if (TABS.some((x) => x.id === t)) setTab(t);
    };
    window.addEventListener("q:tab", onNav);
    return () => window.removeEventListener("q:tab", onNav);
  }, []);

  useEffect(() => {
    if (profile.status !== "ACTIVE") toast(profile.statusReason || "Your account has limited access.", "error");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile.status]);

  const tabs = TABS.filter((t) => cfg.features[t.feature]);
  const current = tabs.some((t) => t.id === tab) ? tab : tabs[0]?.id ?? "farm";
  const maintenance = cfg.maintenance.enabled;

  return (
    <div className="mx-auto flex min-h-[100dvh] max-w-xl flex-col">
      <header className="sticky top-0 z-30 bg-ink/80 px-5 pb-3 pt-[max(env(safe-area-inset-top),14px)] backdrop-blur-xl">
        <div className="flex items-center gap-3">
          <img src="/brand/svg/logo-mark.svg" alt={BRAND.name} width={34} height={34} className="h-[34px] w-[34px]" />
          <div className="min-w-0 flex-1 leading-tight">
            <p className="truncate text-sm font-semibold">{BRAND.name}</p>
            <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-mint">AI Agent</p>
          </div>
          {profile.isDemo ? <span className="chip-gold">Demo</span> : null}
          <div className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 text-right">
            <p className="font-display text-sm font-bold tabular-nums text-mint" aria-label="Balance">
              {pts(profile.balances.main)} <span className="text-[10px] font-semibold text-muted">QUANT</span>
            </p>
          </div>
          <button onClick={() => setAccount(true)} className="rounded-full" aria-label="Account and history">
            <Avatar src={profile.photoUrl} name={profile.displayName} size={36} />
          </button>
        </div>
      </header>

      {maintenance ? (
        <div className="mx-5 mb-3 flex items-start gap-2 rounded-md border border-gold/25 bg-gold/10 p-3 text-sm text-gold">
          <IconInfo size={18} className="mt-0.5 shrink-0" />
          <p>{cfg.maintenance.message || "QUANTORA is under maintenance. Some features may be unavailable."}</p>
        </div>
      ) : null}
      {profile.status !== "ACTIVE" ? (
        <div className="mx-5 mb-3 flex items-start gap-2 rounded-md border border-danger/30 bg-danger/10 p-3 text-sm text-danger">
          <IconBot size={18} className="mt-0.5 shrink-0" />
          <p>{profile.status === "SUSPENDED" ? "Your account is suspended. Contact support if you think this is a mistake." : `Account restricted: ${profile.statusReason ?? "under review"}`}</p>
        </div>
      ) : null}

      <main className="flex-1 px-5 pb-[calc(96px+var(--safe-bottom))]">
        {current === "farm" ? <FarmView onGoTasks={() => setTab("tasks")} /> : null}
        {current === "tasks" ? <TasksView /> : null}
        {current === "trade" ? <TradeView /> : null}
        {current === "friends" ? <FriendsView /> : null}
        {current === "gifts" ? <GiftsView /> : null}
      </main>

      <nav className="fixed inset-x-0 bottom-0 z-30 mx-auto max-w-xl border-t border-white/[0.06] bg-deep/90 px-2 pb-[var(--safe-bottom)] backdrop-blur-xl" aria-label="Main navigation">
        <div className="flex">
          {tabs.map((t) => {
            const Icon = t.icon;
            return (
              <button key={t.id} className="nav-item" data-active={current === t.id} onClick={() => setTab(t.id)} aria-current={current === t.id ? "page" : undefined}>
                <Icon size={22} />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      <AccountSheet open={account} onClose={() => setAccount(false)} />
    </div>
  );
}
