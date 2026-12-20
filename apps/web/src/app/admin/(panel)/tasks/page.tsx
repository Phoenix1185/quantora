"use client";

import Link from "next/link";
import { useState } from "react";
import { qpts, timeAgo } from "@/lib/client";
import { qs, useApi } from "@/components/admin/hooks";
import { usePerm } from "@/components/admin/perm";
import { VERIFICATION_SHORT, type TaskLike } from "@/components/admin/TaskEditor";
import { Alert, Empty, Loading, PageHeader, Pager, Tag } from "@/components/admin/ui";

interface T extends TaskLike {
  pendingCount: number;
}
interface Res {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export default function TasksPage() {
  const [status, setStatus] = useState("all");
  const [q, setQ] = useState("");
  const [applied, setApplied] = useState("");
  const [page, setPage] = useState(1);
  const canManage = usePerm("tasks.manage");
  const { data, error, loading } = useApi<Res>(`/api/admin/tasks${qs({ status: status === "all" ? undefined : status, q: applied, page })}`);

  return (
    <>
      <PageHeader eyebrow="Engagement" title="Tasks" sub="Members earn QUANT rewards for completing tasks. Rewards are paid from a capped points budget; no deposits or purchases are involved." actions={canManage ? <Link className="admin-btn-primary" href="/admin/tasks/new">New task</Link> : null} />
      <div className="card mb-4 flex flex-wrap gap-3 p-4">
        <form className="flex flex-1 gap-2" onSubmit={(e) => { e.preventDefault(); setPage(1); setApplied(q.trim()); }}>
          <input className="admin-input flex-1" placeholder="Search tasks…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search tasks" />
          <button className="admin-btn">Search</button>
        </form>
        <select className="admin-input w-auto" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} aria-label="Task status">
          <option value="all">All live</option>
          <option value="active">Active</option>
          <option value="paused">Paused</option>
          <option value="archived">Archived</option>
        </select>
      </div>
      {error ? <Alert kind="error">{error}</Alert> : loading && !data ? <Loading /> : null}
      {data ? (
        <>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Task</th><th className="hidden md:table-cell">Verification</th><th className="text-right">Reward</th><th className="text-right">Slots</th><th className="text-right">Pending</th><th>Status</th><th className="hidden md:table-cell">Created</th></tr></thead>
              <tbody>
                {data.items.map((t) => (
                  <tr key={t.id}>
                    <td>
                      <Link href={`/admin/tasks/${t.id}`} className="font-medium hover:text-mint">{t.title}</Link>
                      {t.isCompulsory ? <span className="ml-2 rounded bg-gold/15 px-1.5 py-0.5 text-[10px] text-gold">compulsory</span> : null}
                    </td>
                    <td className="hidden text-xs md:table-cell">{VERIFICATION_SHORT[t.verification]}</td>
                    <td className="text-right font-semibold tabular-nums">{qpts(t.reward)}</td>
                    <td className="text-right tabular-nums text-muted">{t.totalSlots != null ? qpts(t.totalSlots) : "∞"}</td>
                    <td className="text-right tabular-nums">{t.pendingCount > 0 ? <Link href={`/admin/submissions?taskId=${t.id}`} className="font-semibold text-gold">{t.pendingCount}</Link> : "0"}</td>
                    <td><Tag value={t.isArchived ? "CANCELLED" : t.isActive ? "ACTIVE" : "PAUSED"} /></td>
                    <td className="hidden text-xs text-muted md:table-cell">{timeAgo(t.createdAt)}</td>
                  </tr>
                ))}
                {data.items.length === 0 ? <tr><td colSpan={7}><Empty>No tasks. Create one to get started.</Empty></td></tr> : null}
              </tbody>
            </table>
          </div>
          <Pager page={page} total={data.total} pageSize={data.pageSize} onChange={setPage} />
        </>
      ) : null}
    </>
  );
}
