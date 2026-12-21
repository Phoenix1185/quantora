"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import type { AdminRole, Permission } from "@quantora/core";
import { api } from "@/lib/client";
import { PermProvider } from "./perm";

interface NavItem {
  href: string;
  label: string;
  icon: string;
  perm?: Permission;
  superOnly?: boolean;
}

const GROUPS: { title: string; items: NavItem[] }[] = [
  {
    title: "Overview",
    items: [
      { href: "/admin", label: "Dashboard", icon: "▦", perm: "reports.read" },
      { href: "/admin/reports", label: "Reports & referrals", icon: "◔", perm: "reports.read" },
      { href: "/admin/health", label: "System health", icon: "✚", perm: "reports.read" },
      { href: "/admin/readiness", label: "Production readiness", icon: "!", perm: "reports.read" },
    ],
  },
  {
    title: "People",
    items: [
      { href: "/admin/users", label: "Users", icon: "☺", perm: "users.read" },
      { href: "/admin/risk", label: "Risk review", icon: "⚠", perm: "users.read" },
      { href: "/admin/support", label: "Support inbox", icon: "✉", perm: "support.manage" },
    ],
  },
  {
    title: "Engagement",
    items: [
      { href: "/admin/tasks", label: "Tasks", icon: "✓", perm: "tasks.read" },
      { href: "/admin/submissions", label: "Review queue", icon: "⌛", perm: "tasks.read" },
      { href: "/admin/gifts", label: "Gifts", icon: "♥", perm: "gifts.manage" },
      { href: "/admin/broadcasts", label: "Broadcasts", icon: "◈", perm: "broadcasts.manage" },
    ],
  },
  {
    title: "Governance",
    items: [
      { href: "/admin/wallet", label: "BEP20 USDT operations", icon: "▣", perm: "withdrawals.manage" },
      { href: "/admin/activity", label: "Activity log", icon: "≡", perm: "audit.read" },
      { href: "/admin/settings", label: "Settings & features", icon: "⚙", perm: "settings.manage" },
      { href: "/admin/staff", label: "Staff & roles", icon: "⌂", perm: "staff.manage" },
      { href: "/admin/security/2fa", label: "Two-factor authentication", icon: "⊙" },
      { href: "/admin/security/passkey", label: "Passkeys", icon: "⌁" },
      { href: "/admin/security/password", label: "Change password", icon: "▣" },
    ],
  },
];

const ROLE_LABEL: Record<string, string> = {
  SUPER_ADMIN: "Super admin",
  TASK_MANAGER: "Task manager",
  MARKETING: "Marketing",
  SUPPORT: "Support",
  ANALYST: "Analyst",
};

export function roleLabel(r: string): string {
  return ROLE_LABEL[r] ?? r;
}

export default function AdminShell({ admin, permissions, children }: { admin: { id: string; name: string; email: string; role: AdminRole }; permissions: readonly Permission[]; children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => setOpen(false), [pathname]);

  const allowed = (p?: Permission) => !p || permissions.includes(p);
  const logout = async () => {
    setBusy(true);
    try {
      await api("/api/admin/logout", { method: "POST", body: {} });
    } catch {
      /* ignore */
    }
    router.push("/admin/login");
    router.refresh();
  };
  const isActive = (href: string) => (href === "/admin" ? pathname === "/admin" : pathname.startsWith(href));

  const nav = (
    <nav className="space-y-6">
      {GROUPS.map((g) => {
        const items = g.items.filter((i) => allowed(i.perm));
        if (!items.length) return null;
        return (
          <div key={g.title}>
            <p className="mb-2 px-3 text-[10px] font-semibold uppercase tracking-[0.18em] text-muted">{g.title}</p>
            <ul className="space-y-0.5">
              {items.map((i) => (
                <li key={i.href}>
                  <Link href={i.href} className={`flex items-center gap-3 rounded-md px-3 py-2 text-sm transition ${isActive(i.href) ? "bg-mint/10 font-semibold text-mint" : "text-muted hover:bg-white/5 hover:text-text"}`}>
                    <span className="w-4 text-center text-[13px]">{i.icon}</span>
                    {i.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </nav>
  );

  return (
    <div className="min-h-dvh bg-ink text-text">
      {/* desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-white/[0.06] bg-deep px-3 py-5 lg:flex">
        <Link href="/admin" className="mb-7 flex items-center gap-2 px-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/svg/logo.svg" alt="QUANTORA" className="h-8 w-auto" />
        </Link>
        <div className="flex-1 overflow-y-auto">{nav}</div>
        <div className="mt-6 rounded-md border border-white/[0.06] bg-white/[0.02] p-3 text-xs">
          <p className="font-semibold text-text">{admin.name}</p>
          <p className="truncate text-muted">{admin.email}</p>
          <p className="mt-1 inline-flex rounded-full bg-white/10 px-2 py-0.5 text-[10px] uppercase tracking-wide text-muted">{roleLabel(admin.role)}</p>
          <div className="mt-3 flex gap-2">
            <Link href="/" className="text-mint hover:underline">
              Open app
            </Link>
            <button className="text-muted hover:text-danger" disabled={busy} onClick={logout}>
              Sign out
            </button>
          </div>
        </div>
      </aside>

      {/* mobile top bar */}
      <header className="sticky top-0 z-30 flex items-center justify-between border-b border-white/[0.06] bg-ink/90 px-4 py-3 backdrop-blur lg:hidden">
        <Link href="/admin">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/svg/logo.svg" alt="QUANTORA" className="h-7 w-auto" />
        </Link>
        <button className="rounded-md border border-white/10 px-3 py-1.5 text-sm" onClick={() => setOpen(true)} aria-label="Open navigation">
          ☰ Menu
        </button>
      </header>
      {open ? (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-black/60" onClick={() => setOpen(false)} aria-hidden />
          <aside className="absolute inset-y-0 left-0 w-72 overflow-y-auto bg-deep p-4 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <span className="font-semibold">Control centre</span>
              <button className="p-2 text-muted" onClick={() => setOpen(false)} aria-label="Close navigation">
                ✕
              </button>
            </div>
            {nav}
            <div className="mt-6 flex gap-4 border-t border-white/10 pt-4 text-sm">
              <Link href="/" className="text-mint">
                Open app
              </Link>
              <button className="text-muted" onClick={logout}>
                Sign out
              </button>
            </div>
          </aside>
        </div>
      ) : null}

      <main className="lg:pl-64">
        <div className="mx-auto max-w-[1200px] px-4 py-6 sm:px-6 lg:px-10 lg:py-9">
          <PermProvider perms={permissions}>{children}</PermProvider>
        </div>
      </main>
    </div>
  );
}
