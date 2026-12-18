"use client";

import { createContext, useContext, type ReactNode } from "react";
import type { Permission } from "@quantora/core";

const Ctx = createContext<readonly Permission[]>([]);

export function PermProvider({ perms, children }: { perms: readonly Permission[]; children: ReactNode }) {
  return <Ctx.Provider value={perms}>{children}</Ctx.Provider>;
}

export function usePerm(perm: Permission): boolean {
  return useContext(Ctx).includes(perm);
}

export function usePerms(): readonly Permission[] {
  return useContext(Ctx);
}
