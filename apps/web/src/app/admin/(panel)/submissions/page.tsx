"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { api, fmtDate, qpts, timeAgo } from "@/lib/client";
import { errMsg, qs, useApi } from "@/components/admin/hooks";
import { usePerm } from "@/components/admin/perm";
import { Alert, ConfirmModal, Drawer, Empty, Field, Loading, PageHeader, Pager, Panel, Tag } from "@/components/admin/ui";

interface Sub {
  id: string;
  status: string;
  createdAt: string;
  accountIdentifier: string | null;
  note: string | null;
  duplicateProof: boolean;
  proofHash: string | null;
  visitStartedAt: string | null;
  reviewNote: string | null;
  task: { id: string; title: string; reward: string; verification: string; isCompulsory: boolean };
  user: { id: string; telegramId: string; username: string | null; firstName: string | null; status: string };
}
interface Res {
  items: Sub[];
  total: number;
  page: number;
  pageSize: number;
  counts: Record<string, number>;
}
interface Detail extends Sub {
  attempt: number;
  proofPath: string | null;
  proofMime: string | null;
  proofSize: number | null;
  reviewedAt: string | null;
  ledgerTxId: string | null;
  sameHashCount: number;
  task: Sub["task"] & { description: string; instructions: string | null; category: string; destinationUrl: string | null; chatId: string | null; chatLabel: string | null };
  user: Sub["user"] & { lastName: string | null; createdAt: string };
}

const STATUSES = [
  ["pending", "Pending"],
  ["all", "All"],
  ["APPROVED", "Approved"],
  ["REJECTED", "Rejected"],
  ["RESUBMISSION_REQUESTED", "Resubmission requested"],
  ["EXPIRED", "Expired"],
];

function SubmissionsInner() {
  const sp = useSearchParams();
  const router = useRouter();
  const [status, setStatus] = useState(sp.get("status") ?? "pending");
  const [taskId, setTaskId] = useState(sp.get("taskId") ?? "");
  const [duplicates, setDuplicates] = useState(false);
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [openId, setOpenId] = useState<string | null>(null);
  const [bulk, setBulk] = useState<null | "approve" | "reject">(null);
  const [bulkNote, setBulkNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ k: "ok" | "error"; t: string } | null>(null);
  const canReview = usePerm("tasks.review");
  const userId = sp.get("userId") ?? "";

  const url = `/api/admin/submissions${qs({ status, taskId, userId, duplicates: duplicates ? 1 : undefined, page, pageSize: 25 })}`;
  const { data, error, loading, reload } = useApi<Res>(url);
  useEffect(() => setSelected(new Set()), [url]);

  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const pendingIds = (data?.items ?? []).filter((i) => (i.status === "SUBMITTED" || i.status === "UNDER_REVIEW") && !i.duplicateProof).map((i) => i.id);
  const allSel = pendingIds.length > 0 && pendingIds.every((id) => selected.has(id));

  const runBulk = async () => {
    if (!bulk) return;
    setBusy(true);
    setMsg(null);
    try {
      const r = await api<{ succeeded: number; failed: { message?: string }[] }>("/api/admin/submissions/bulk", { method: "POST", body: { ids: Array.from(selected), action: bulk, note: bulkNote, confirm: true } });
      setMsg(r.failed.length ? { k: "error", t: `${r.succeeded} ${bulk === "approve" ? "approved" : "rejected"}, ${r.failed.length} failed: ${r.failed.map((f) => f.message).filter(Boolean).slice(0, 3).join("; ")}` } : { k: "ok", t: `${r.succeeded} submissions ${bulk === "approve" ? "approved and paid" : "rejected"}.` });
      setBulk(null);
      setBulkNote("");
      setSelected(new Set());
      await reload();
    } catch (e) {
      setMsg({ k: "error", t: errMsg(e) });
    } finally {
      setBusy(false);
    }
  };

  const counts = data?.counts ?? {};
  return (
    <>
      <PageHeader eyebrow="Engagement" title="Review queue" sub="Approve to pay the task reward into the member's main account balance. Duplicate proofs (identical files) are flagged and cannot be bulk-approved." />
      <div className="mb-4 flex flex-wrap gap-2">
        {(["SUBMITTED", "UNDER_REVIEW", "APPROVED", "REJECTED", "RESUBMISSION_REQUESTED", "EXPIRED"] as const).map((k) => (
          <button key={k} className="rounded-full bg-white/5 px-3 py-1 text-xs text-muted" onClick={() => { setStatus(k); setPage(1); router.replace(`/admin/submissions${qs({ status: k, taskId, userId })}`); }}>
            <span className="font-semibold text-text">{counts[k] ?? 0}</span> {k.replace(/_/g, " ").toLowerCase()}
          </button>
        ))}
      </div>
      <div className="card mb-4 flex flex-wrap items-center gap-3 p-4">
        <select className="admin-input w-auto" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} aria-label="Status">
          {STATUSES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        <input className="admin-input max-w-[240px]" placeholder="Task ID (optional)" value={taskId} onChange={(e) => { setTaskId(e.target.value.trim()); setPage(1); }} aria-label="Filter by task" />
        <label className="flex items-center gap-2 text-sm text-muted">
          <input type="checkbox" checked={duplicates} onChange={(e) => { setDuplicates(e.target.checked); setPage(1); }} className="accent-[#C4FF3D]" /> Duplicate proofs only
        </label>
        {userId ? <Link className="text-xs text-mint hover:underline" href="/admin/submissions">Clear member filter</Link> : null}
        {canReview && selected.size > 0 ? (
          <div className="ml-auto flex gap-2">
            <button className="admin-btn-primary" disabled={busy} onClick={() => { setBulkNote(""); setBulk("approve"); }}>Approve {selected.size}</button>
            <button className="admin-btn-danger" disabled={busy} onClick={() => { setBulkNote(""); setBulk("reject"); }}>Reject {selected.size}</button>
          </div>
        ) : null}
      </div>
      {msg ? <div className="mb-4"><Alert kind={msg.k}>{msg.t}</Alert></div> : null}
      {error ? <Alert kind="error">{error}</Alert> : loading && !data ? <Loading /> : null}
      {data ? (
        <>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  {canReview ? <th className="w-8"><input type="checkbox" aria-label="Select all pending" checked={allSel} onChange={() => setSelected(allSel ? new Set() : new Set(pendingIds))} className="accent-[#C4FF3D]" /></th> : null}
                  <th>Member</th>
                  <th>Task</th>
                  <th className="text-right">Reward</th>
                  <th>Status</th>
                  <th className="hidden md:table-cell">Submitted</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((s) => {
                  const pending = s.status === "SUBMITTED" || s.status === "UNDER_REVIEW";
                  return (
                    <tr key={s.id} className="cursor-pointer" onClick={() => setOpenId(s.id)}>
                      {canReview ? (
                        <td onClick={(e) => e.stopPropagation()}>
                          {pending ? <input type="checkbox" aria-label="Select submission" checked={selected.has(s.id)} onChange={() => toggle(s.id)} className="accent-[#C4FF3D]" /> : null}
                        </td>
                      ) : null}
                      <td>
                        <Link href={`/admin/users/${s.user.id}`} onClick={(e) => e.stopPropagation()} className="font-medium hover:text-mint">{s.user.firstName ?? s.user.username ?? "Member"}</Link>
                        <div className="text-xs text-muted">{s.user.username ? `@${s.user.username}` : ""}</div>
                      </td>
                      <td>
                        <span className="line-clamp-1">{s.task.title}</span>
                        {s.duplicateProof ? <span className="mt-0.5 inline-block rounded bg-danger/15 px-1.5 py-0.5 text-[10px] font-semibold text-danger">duplicate proof</span> : null}
                      </td>
                      <td className="text-right font-semibold tabular-nums">{qpts(s.task.reward)}</td>
                      <td><Tag value={s.status} /></td>
                      <td className="hidden whitespace-nowrap text-xs text-muted md:table-cell">{timeAgo(s.createdAt)}</td>
                    </tr>
                  );
                })}
                {data.items.length === 0 ? <tr><td colSpan={6}><Empty>Nothing here.</Empty></td></tr> : null}
              </tbody>
            </table>
          </div>
          <Pager page={page} total={data.total} pageSize={data.pageSize} onChange={setPage} />
        </>
      ) : null}

      <SubmissionDrawer id={openId} onClose={() => setOpenId(null)} onChanged={() => { void reload(); setMsg({ k: "ok", t: "Review saved." }); }} />

      <ConfirmModal
        open={bulk !== null}
        title={bulk === "approve" ? `Approve ${selected.size} submissions?` : `Reject ${selected.size} submissions?`}
        body={
          <div className="space-y-3">
            <p>{bulk === "approve" ? `This pays the task rewards (points) to each member. This cannot be undone from the ledger; use an admin debit to reverse if needed.` : "Rejected members are notified with your note and can try again if the task allows."}</p>
            <Field label={bulk === "approve" ? "Note (optional)" : "Reason (required)"}>
              <textarea className="admin-input" rows={2} value={bulkNote} onChange={(e) => setBulkNote(e.target.value)} />
            </Field>
          </div>
        }
        confirmLabel={bulk === "approve" ? "Approve & pay" : "Reject"}
        danger={bulk === "reject"}
        busy={busy}
        requireText={bulk === "approve" ? "APPROVE" : undefined}
        onClose={() => setBulk(null)}
        onConfirm={() => {
          if (bulk === "reject" && bulkNote.trim().length < 3) { setMsg({ k: "error", t: "Add a rejection reason." }); return; }
          void runBulk();
        }}
      />
    </>
  );
}

function SubmissionDrawer({ id, onClose, onChanged }: { id: string | null; onClose: () => void; onChanged: () => void }) {
  const [d, setD] = useState<Detail | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<null | "approve" | "reject" | "request_resubmission">(null);
  const canReview = usePerm("tasks.review");

  useEffect(() => {
    setD(null);
    setErr(null);
    setNote("");
    setConfirm(null);
    if (!id) return;
    let live = true;
    api<Detail>(`/api/admin/submissions/${id}`)
      .then((r) => live && setD(r))
      .catch((e) => live && setErr(errMsg(e)));
    return () => {
      live = false;
    };
  }, [id]);

  const act = async (action: "approve" | "reject" | "request_resubmission" | "mark_under_review") => {
    if (!id) return;
    setBusy(true);
    setErr(null);
    try {
      await api(`/api/admin/submissions/${id}`, { method: "POST", body: { action, note } });
      setConfirm(null);
      onChanged();
      onClose();
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Drawer open={!!id} title="Review submission" onClose={onClose}>
      {!d && !err ? <Loading rows={5} /> : null}
      {err ? <Alert kind="error">{err}</Alert> : null}
      {d ? (
        <div className="space-y-4 text-sm">
          <div className="flex flex-wrap items-center gap-2"><Tag value={d.status} />{d.duplicateProof ? <span className="rounded bg-danger/15 px-2 py-0.5 text-xs font-semibold text-danger">Duplicate proof</span> : null}</div>
          <div className="card-2 p-4">
            <p className="font-display font-semibold">{d.task.title}</p>
            <p className="text-xs text-muted">{d.task.description}</p>
            {d.task.instructions ? <p className="mt-2 whitespace-pre-wrap text-xs text-muted">{d.task.instructions}</p> : null}
            <p className="mt-2 text-sm">Reward: <span className="font-semibold text-mint">{qpts(d.task.reward)} pts</span> · attempt {d.attempt} · verification {d.task.verification}</p>
          </div>
          <dl className="space-y-2">
            {[
              ["Member", <Link key="u" href={`/admin/users/${d.user.id}`} className="text-mint hover:underline">{d.user.firstName ?? d.user.username ?? "Member"} {d.user.username ? `@${d.user.username}` : ""}</Link>],
              ["Submitted", fmtDate(d.createdAt)],
              ["Account / identifier", d.accountIdentifier || "—"],
              ["Member note", d.note || "—"],
              ["Visit started", d.visitStartedAt ? fmtDate(d.visitStartedAt) : "—"],
              ["Proof hash", d.proofHash ? `${d.proofHash.slice(0, 16)}… (${d.sameHashCount} other submission${d.sameHashCount === 1 ? "" : "s"} with same file)` : "—"],
              ["Reviewed", d.reviewedAt ? fmtDate(d.reviewedAt) : "—"],
              ["Review note", d.reviewNote || "—"],
            ].map(([k, v]) => (
              <div key={String(k)} className="flex items-start justify-between gap-4">
                <dt className="text-muted">{k}</dt>
                <dd className="text-right break-words">{v}</dd>
              </div>
            ))}
          </dl>
          {d.proofPath ? (
            <a href={`/api/admin/submissions/${d.id}/proof`} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-md border border-white/10">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`/api/admin/submissions/${d.id}/proof`} alt="Submitted proof" className="max-h-[380px] w-full object-contain" />
            </a>
          ) : null}
          {canReview && (d.status === "SUBMITTED" || d.status === "UNDER_REVIEW") ? (
            <Panel title="Decision">
              <Field label="Note to member (required for reject / resubmission)">
                <textarea className="admin-input" rows={3} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
              </Field>
              <div className="mt-3 flex flex-wrap gap-2">
                <button className="admin-btn-primary" onClick={() => setConfirm("approve")} disabled={busy}>Approve & pay {qpts(d.task.reward)} pts</button>
                <button className="admin-btn-danger" onClick={() => setConfirm("reject")} disabled={busy}>Reject</button>
                <button className="admin-btn" onClick={() => setConfirm("request_resubmission")} disabled={busy}>Request resubmission</button>
                {d.status === "SUBMITTED" ? <button className="admin-btn" onClick={() => act("mark_under_review")} disabled={busy}>Mark under review</button> : null}
              </div>
            </Panel>
          ) : null}
        </div>
      ) : null}
      <ConfirmModal
        open={confirm !== null}
        title={confirm === "approve" ? "Approve and pay?" : confirm === "reject" ? "Reject this submission?" : "Request a new submission?"}
        body={<p>{confirm === "approve" ? `This credits ${qpts(d?.task.reward ?? 0)} points to the member and notifies them.` : "The member is notified with your note."}</p>}
        danger={confirm === "reject"}
        busy={busy}
        confirmLabel={confirm === "approve" ? "Approve & pay" : confirm === "reject" ? "Reject" : "Request resubmission"}
        onClose={() => setConfirm(null)}
        onConfirm={() => {
          if (confirm === "approve") void act("approve");
          else if (confirm === "reject") {
            if (note.trim().length < 3) { setErr("Add a short note explaining the decision."); setConfirm(null); return; }
            void act("reject");
          } else if (confirm) {
            if (note.trim().length < 3) { setErr("Add a short note explaining what is needed."); setConfirm(null); return; }
            void act("request_resubmission");
          }
        }}
      />
    </Drawer>
  );
}

export default function SubmissionsPage() {
  return (
    <Suspense fallback={<Loading />}>
      <SubmissionsInner />
    </Suspense>
  );
}
