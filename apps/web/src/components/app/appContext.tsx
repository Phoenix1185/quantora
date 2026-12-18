"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { api } from "@/lib/client";
import type { AppConfigPublic, Profile } from "@/lib/types";

interface AppState {
  profile: Profile;
  cfg: AppConfigPublic;
  refresh: () => Promise<void>;
  /** Points of the main balance updated optimistically after a claim. */
  setMainBalance: (value: string) => void;
  go: (tab: TabId) => void;
}

export type TabId = "trade" | "friends" | "farm" | "gifts" | "account" | "tasks";

const Ctx = createContext<AppState | null>(null);

export function useApp(): AppState {
  const v = useContext(Ctx);
  if (!v) throw new Error("useApp outside provider");
  return v;
}

export function AppProvider({ profile, cfg, go, children }: { profile: Profile; cfg: AppConfigPublic; go: (tab: TabId) => void; children: ReactNode }) {
  const [p, setP] = useState(profile);
  const inflight = useRef(false);
  useEffect(() => setP(profile), [profile]);

  const refresh = useCallback(async () => {
    if (inflight.current) return;
    inflight.current = true;
    try {
      setP(await api<Profile>("/api/me"));
    } catch {
      /* keep last profile */
    } finally {
      inflight.current = false;
    }
  }, []);

  const setMainBalance = useCallback((value: string) => {
    setP((cur) => {
      const main = value;
      return { ...cur, balances: { ...cur.balances, main, total: String(BigInt(main) + BigInt(cur.balances.frozen)) } };
    });
  }, []);

  // refresh balances while the app is visible
  useEffect(() => {
    const id = setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, 45_000);
    return () => clearInterval(id);
  }, [refresh]);

  return <Ctx.Provider value={{ profile: p, cfg, refresh, setMainBalance, go }}>{children}</Ctx.Provider>;
}
