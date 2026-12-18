import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { ROLE_PERMISSIONS } from "@quantora/core";
import { getAdminCtx } from "@/lib/adminGuard";
import AdminShell from "@/components/admin/AdminShell";

export const metadata: Metadata = { title: "Control centre", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function PanelLayout({ children }: { children: React.ReactNode }) {
  const ctx = await getAdminCtx();
  if (!ctx) redirect("/admin/login");
  return (
    <AdminShell admin={{ id: ctx.admin.id, name: ctx.admin.name, email: ctx.admin.email, role: ctx.admin.role }} permissions={ROLE_PERMISSIONS[ctx.admin.role]}>
      {children}
    </AdminShell>
  );
}
