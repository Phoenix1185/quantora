"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { api, pts, qpts } from "@/lib/client";
import { errMsg, useApi } from "@/components/admin/hooks";
import { usePerm } from "@/components/admin/perm";
import TaskEditor, { VERIFICATION_SHORT, type TaskLike } from "@/components/admin/TaskEditor";
import { Alert, ConfirmModal, Kpi, Loading, PageHeader, Panel } from "@/components/admin/ui";

interface Res {
  task: TaskLike;
  analytics: { counts: Record<string, number>; approvalRate: number | null; rewardCost: string };
}

export default function TaskDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { data, error, loading, reload } = useApi<Res>(`/api/admin/tasks/${id}`);
  const canManage = usePerm("tasks.manage");
  const [msg, setMsg] = useState<{ k: "ok" | "error"; t: string } | null>(null);
  const [archive, setArchive] = useState(false);
  const [busy, setBusy] = useState(false);

  if (error) return <Alert kind="error">{error}</Alert>;
  if (loading && !data) return <Loading rows={6} />;
  if (!data) return null;
  const { task, analytics } = data;

  const act = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
      setMsg({ k: "ok", t: ok });
    } catch (e) {
      setMsg({ k: "error", t: errMsg(e) });
    } finally {
      setBusy(false);
      setArchive(false);
    }
  };
  const duplicate = () =>
    act(async () => {
      const r = await api<{ id: string }>(`/api/admin/tasks/${id}`, { method: "PATCH", body: { duplicate: true } });
      router.push(`/admin/tasks/${r.id}`);
    }, "Duplicated.");

  return (
    <>
      <p className="mb-3 text-xs text-muted"><Link href="/admin/tasks" className="hover:text-mint">← Tasks</Link></p>
      <PageHeader
        eyebrow="Task"
        title={task.title}
        sub={`${VERIFICATION_SHORT[task.verification]} · reward ${qpts(task.reward)} QUANT · ${task.isArchived ? "archived" : task.isActive ? "active" : "paused"}`}
        actions={
          canManage ? (
            <>
              <button className="admin-btn" onClick={duplicate} disabled={busy}>Duplicate</button>
              {task.isArchived ? (
                <button className="admin-btn" onClick={() => act(() => api(`/api/admin/tasks/${id}`, { method: "PATCH", body: { archived: false } }), "Task restored.")} disabled={busy}>Restore</button>
              ) : (
                <button className="admin-btn-danger" onClick={() => setArchive(true)}>Archive</button>
              )}
            </>
          ) : null
        }
      />
      {msg ? <div className="mb-4"><Alert kind={msg.k}>{msg.t}</Alert></div> : null}

      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Kpi label="Approved" value={pts(analytics.counts.APPROVED ?? 0)} tone="mint" />
        <Kpi label="Pending" value={pts((analytics.counts.SUBMITTED ?? 0) + (analytics.counts.UNDER_REVIEW ?? 0))} tone="gold" hint={<Link className="hover:underline" href={`/admin/submissions?taskId=${id}`}>Open review queue →</Link> as never} />
        <Kpi label="Rejected" value={pts(analytics.counts.REJECTED ?? 0)} tone="danger" />
        <Kpi label="Approval rate" value={analytics.approvalRate === null ? "—" : `${analytics.approvalRate}%`} hint={`${qpts(analytics.rewardCost)} QUANT paid out`} />
      </div>

      <Panel title={canManage ? "Edit task" : "Task details"} className="mb-4">
        {canManage ? <TaskEditor initial={task} /> : <p className="text-sm text-muted">Your role can view this task but not edit it.</p>}
      </Panel>

      <ConfirmModal open={archive} title="Archive this task?" body="Members will no longer see or submit this task. Pending submissions can still be reviewed. You can restore it later." danger confirmLabel="Archive" busy={busy} onClose={() => setArchive(false)} onConfirm={() => act(() => api(`/api/admin/tasks/${id}`, { method: "PATCH", body: { archived: true } }), "Task archived.")} />
    </>
  );
}
