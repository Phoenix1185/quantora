"use client";

import { useCallback, useEffect, useState } from "react";
import { BRAND } from "@/lib/brand";
import { api, ApiError, qpts } from "@/lib/client";
import { openLink, tg } from "@/lib/telegram";
import type { AppConfigPublic, Profile, UserTask } from "@/lib/types";
import { AppProvider, useApp, type TabId } from "./appContext";
import { AccountView } from "./AccountView";
import { FarmView } from "./FarmView";
import { FriendsView } from "./FriendsView";
import { GiftsView } from "./GiftsView";
import { Landing } from "./Landing";
import { TasksView } from "./TasksView";
import { Avatar, IconBot, IconFarm, IconFriends, IconGift, IconInfo, IconUser, Skeleton, useToast } from "./ui";

type Tab = TabId;
const TABS: { id: Tab; label: string; icon: typeof IconFarm; feature?: keyof AppConfigPublic["features"] }[] = [
  { id: "farm", label: "Farm", icon: IconFarm, feature: "farm" },
  { id: "friends", label: "Friends", icon: IconFriends, feature: "friends" },
  { id: "tasks", label: "Tasks", icon: IconBot, feature: "tasks" },
  { id: "gifts", label: "Gifts", icon: IconGift, feature: "gifts" },
  { id: "account", label: "Account", icon: IconUser },
];

function deviceId(): string {
  const key = "quantora-device-id";
  const existing = window.localStorage.getItem(key);
  if (existing) return existing;
  const created = crypto.randomUUID();
  window.localStorage.setItem(key, created);
  return created;
}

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
        const res = await api<{ profile: Profile }>("/api/auth/telegram", { body: { initData: w.initData, deviceId: deviceId() } });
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
    return <Landing botUsername={cfg.brand.botUsername} />;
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
  const [gateTask, setGateTask] = useState<UserTask | null>(null);
  const [gateBusy, setGateBusy] = useState(false);

  useEffect(() => {
    const saved = localStorage.getItem("q_tab") as Tab | null;
    const requested = new URLSearchParams(window.location.search).get("tab") as Tab | null;
    if (requested && TABS.some((t) => t.id === requested)) {
      setTab(requested);
      localStorage.setItem("q_tab", requested);
    } else if (saved === "trade") {
      localStorage.setItem("q_tab", "farm");
      setTab("farm");
    } else if (saved && TABS.some((t) => t.id === saved)) setTab(saved);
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

  useEffect(() => {
    let cancelled = false;
    void api<{ tasks: UserTask[] }>("/api/tasks").then((r) => {
      if (!cancelled) {
        const required = r.tasks.find((task) => task.isCompulsory && task.approvedByUser < task.perUserLimit);
        setGateTask(required ?? null);
      }
    }).catch(() => undefined);
    return () => { cancelled = true; };
  }, []);

  async function verifyGate() {
    if (!gateTask) return;
    setGateBusy(true);
    try {
      await api(`/api/tasks/${gateTask.id}/submit`, { body: {} });
      setGateTask(null);
      toast("Announcement channel membership verified.", "success");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Join the announcement channel first, then try again.", "error");
    } finally {
      setGateBusy(false);
    }
  }

  const tabs = TABS.filter((t) => !t.feature || cfg.features[t.feature]);
  const current = tabs.some((t) => t.id === tab) ? tab : tabs.find((t) => t.id === "farm")?.id ?? tabs[0]?.id ?? "account";
  const maintenance = cfg.maintenance.enabled;

  if (profile.status !== "ACTIVE") {
    return (
      <main className="mx-auto flex min-h-[100dvh] max-w-xl items-center justify-center px-5 py-10">
        <section className="card w-full border-danger/30 p-6 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-danger/15 text-danger"><IconBot size={28} /></div>
          <p className="eyebrow mt-5 text-danger">Access restricted</p>
          <h1 className="mt-2 text-2xl font-bold">Account restricted</h1>
          <p className="mt-3 text-sm leading-relaxed text-muted">Account restricted, rule violation: according to the rules, only one account per person is allowed.</p>
          <p className="mt-2 text-sm leading-relaxed text-muted">Contact support if you believe this is incorrect.</p>
          <button className="btn-primary mt-6 block w-full" onClick={() => tg()?.showAlert?.("Please contact QUANTORA support through the Telegram chat.")}>Contact support</button>
        </section>
      </main>
    );
  }

  return (
    <div className="mx-auto flex h-[100dvh] w-full min-w-0 max-w-xl flex-col overflow-hidden">
      <header className="sticky top-0 z-30 bg-ink/80 px-4 pb-3 pt-[max(env(safe-area-inset-top),14px)] backdrop-blur-xl sm:px-5">
        <div className="flex min-w-0 items-center gap-2 sm:gap-3">
          <img src="/brand/svg/logo-mark.svg" alt={BRAND.name} width={34} height={34} className="h-[34px] w-[34px] shrink-0" />
          <div className="min-w-0 flex-1 leading-tight">
            <p className="truncate text-sm font-semibold">{profile.displayName}</p>
            <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-mint">
              <span className="h-1.5 w-1.5 rounded-full bg-mint" /> {profile.username ? `@${profile.username}` : "QUANTORA member"}
            </p>
          </div>
          <span className="chip-violet shrink-0 px-2 text-[10px]">Lv {profile.agent.level}</span>
          <div className="min-w-0 max-w-[96px] shrink-0 rounded-full border border-white/10 bg-white/[0.04] px-2 py-1.5 text-right sm:max-w-none sm:px-3">
            <p className="max-w-full truncate font-display text-xs font-bold tabular-nums text-mint sm:text-sm" aria-label="Balance">
              {qpts(profile.balances.total)} <span className="text-[9px] font-semibold text-muted sm:text-[10px]">QUANT</span>
            </p>
          </div>
          <button onClick={() => setTab("account")} className="shrink-0 rounded-full" aria-label="Account and history">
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
          <p>{profile.status === "SUSPENDED" ? "Account restricted, rule violation: only one account per person is allowed. Contact support if you believe this is incorrect." : `Account restricted: ${profile.statusReason ?? "under review"}`}</p>
        </div>
      ) : null}

        <main key={current} className="min-h-0 min-w-0 w-full flex-1 overflow-y-auto overscroll-y-contain px-4 pb-4 sm:px-5">
          {current === "farm" ? <FarmView onGoTasks={() => setTab("tasks")} /> : null}
          {current === "tasks" ? <TasksView /> : null}
          {current === "friends" ? <FriendsView /> : null}
        {current === "gifts" ? <GiftsView /> : null}
        {current === "account" ? <AccountView /> : null}
      </main>

      <nav className="relative z-30 mx-auto mb-[calc(8px+var(--safe-bottom))] w-[calc(100%-16px)] max-w-xl shrink-0 rounded-full border border-white/[0.08] bg-deep/95 px-1.5 py-1 shadow-2xl backdrop-blur-xl sm:w-[calc(100%-24px)] sm:px-2 sm:py-1.5" aria-label="Main navigation">
        <div className="flex min-w-0 items-center">
          {tabs.map((t) => {
            const Icon = t.icon;
            return (
              <button key={t.id} className={`nav-item min-w-0 px-0.5 ${t.id === "farm" ? "nav-item-farm" : ""}`} data-active={current === t.id} onClick={() => setTab(t.id)} aria-current={current === t.id ? "page" : undefined}>
                <Icon size={22} />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {gateTask ? (
        <div className="fixed inset-0 z-50 flex items-end justify-center overflow-y-auto overscroll-contain bg-black/70 p-4 backdrop-blur-sm sm:items-center">
          <section className="card max-h-[calc(100dvh-2rem)] w-full max-w-md overflow-y-auto overscroll-contain border-mint/25 p-5 shadow-2xl sm:p-6" role="dialog" aria-modal="true" aria-labelledby="announcement-gate-title">
            <p className="eyebrow text-mint">Required before entry</p>
            <h2 id="announcement-gate-title" className="mt-2 text-2xl font-bold">Join the QUANTORA announcement channel</h2>
            <p className="mt-3 text-sm leading-relaxed text-muted">Join <strong className="text-text">@aiagentquantora</strong> to receive official announcements. You must complete this compulsory task before using the Mini App.</p>
            <button className="btn-primary mt-6 w-full" onClick={() => openLink("https://t.me/aiagentquantora")}>Open announcement channel</button>
            <button className="btn-ghost mt-2 w-full" onClick={() => void verifyGate()} disabled={gateBusy}>{gateBusy ? "Checking membership…" : "I joined — verify membership"}</button>
          </section>
        </div>
      ) : null}

    </div>
  );
}
