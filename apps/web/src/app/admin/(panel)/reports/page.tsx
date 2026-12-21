import { redirect } from "next/navigation";
import { hasPermission } from "@quantora/core";
import { getAdminCtx } from "@/lib/adminGuard";
import ReportsPageClient from "./ReportsPageClient";

export const dynamic = "force-dynamic";

export default async function ReportsPage() {
  const ctx = await getAdminCtx();
  if (!ctx) redirect("/admin/login");
  if (!hasPermission(ctx.admin.role, "reports.read")) redirect("/admin");
  return <ReportsPageClient />;
}
