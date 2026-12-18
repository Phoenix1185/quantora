"use client";

import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { api, fmtDate, pts, timeAgo } from "@/lib/client";
import { errMsg, useApi } from "@/components/admin/hooks";
import { Alert, ConfirmModal, Empty, Field, Loading, Modal, PageHeader, ProgressBar, Tag } from "@/components/admin/ui";

const SEGMENTS: [string, string][] = [
  ["all", "All active users"],
  ["new_7d", "Joined in the last 7 days"],
  ["active_7d", "Active in the last 7 days"],
  ["inactive_7d", "Inactive for 7+ days"],
  ["referrers", "Users with referrals"],
  ["task_users", "Users who completed a task"],
  ["qualified", "Qualified (first claim / task)"],
  ["gift_users", "Users who claimed a gift"],
];

interface B {
  id: string;
  title: string;
  content: string;
  buttons: { text: string; url: string }[] | null;
  imageUrl: string | null;
  audience: { segments: string[]; userIds?: string[]; excludeIds?: string[] };
  status: string;
  scheduledAt: string | null;
  targetCount: number;
  sentCount: number;
  failedCount: number;
  blockedCount: number;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}
interface Detail extends B {
  counts: Record<string, number>;
  failures: { id: string; status: string; error: string | null; attempts: number; user: { id: string; username: string | null; firstName: string | null } }[];
}

function toLocal(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

interface Form {
  title: string;
  content: string;
  buttons: { text: string; url: string }[];
  imageUrl: string;
  segments: string[];
  exclude: string;
  scheduledAt: string;
}
const blank: Form = { title: "", content: "", buttons: [], imageUrl: "", segments: ["active_7d"], exclude: "", scheduledAt: "" };

function Composer({ draft, onDone, onClose }: { draft: B | null; onDone: (id: string, msg: string) => void; onClose: () => void }) {
  const [f, setF] = useState<Form>(() =>
    draft
      ? { title: draft.title, content: draft.content, buttons: draft.buttons ?? [], imageUrl: draft.imageUrl ?? "", segments: draft.audience?.segments ?? [], exclude: (draft.audience?.excludeIds ?? []).join(","), scheduledAt: toLocal(draft.scheduledAt) }
      : blank
  );
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [when, setWhen] = useState<null | "now" | "later">(null);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const segKey = f.segments.join(",");
  const { data: aud } = useApi<{ count: number }>(segKey ? `/api/admin/broadcasts/audience?segments=${encodeURIComponent(segKey)}` : null, [segKey]);
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((s) => ({ ...s, [k]: v }));

  const save = async (action: "draft" | "send_now" | "schedule") => {
    setBusy(true);
    setErr(null);
    const body = {
      title: f.title,
      content: f.content,
      buttons: f.buttons.filter((b) => b.text.trim() && b.url.trim()),
      imageUrl: f.imageUrl.trim() || null,
      audience: { segments: f.segments, excludeIds: f.exclude.split(/[,\s]+/).map((s) => s.trim()).filter(Boolean).slice(0, 500) },
      scheduledAt: action === "schedule" ? new Date(f.scheduledAt).toISOString() : null,
      action,
    };
    try {
      if (draft) {
        await api(`/api/admin/broadcasts/${draft.id}`, { method: "PATCH", body });
        if (action === "send_now" || action === "schedule") await api(`/api/admin/broadcasts/${draft.id}/action`, { method: "POST", body: { action: "queue", scheduledAt: action === "schedule" ? new Date(f.scheduledAt).toISOString() : null } });
        onDone(draft.id, action === "send_now" ? "Draft queued for sending." : action === "schedule" ? "Draft scheduled." : "Draft saved.");
      } else {
        const b = await api<{ id: string }>("/api/admin/broadcasts", { method: "POST", body });
        onDone(b.id, action === "draft" ? "Draft saved." : action === "send_now" ? "Broadcast queued for sending." : "Broadcast scheduled.");
      }
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  const updateButton = (i: number, patch: Partial<{ text: string; url: string }>) => set("buttons", f.buttons.map((b, j) => (j === i ? { ...b, ...patch } : b)));
  const valid = f.title.trim().length >= 3 && f.content.trim().length >= 1 && f.segments.length > 0;

  return (
    <Modal open title={draft ? "Edit draft" : "New broadcast"} onClose={onClose} footer={
      <>
        <button className="admin-btn" disabled={busy} onClick={onClose}>Cancel</button>
        <button className="admin-btn" disabled={busy || !valid} onClick={() => save("draft")}>Save draft</button>
        <button className="admin-btn" disabled={busy || !valid || !f.scheduledAt} onClick={() => { setConfirmCancel(true); }}>Schedule</button>
        <button className="admin-btn-primary" disabled={busy || !valid} onClick={() => setWhen("now")}>Send now</button>
      </>
    }>
      <div className="space-y-3">
        {err ? <Alert kind="error">{err}</Alert> : null}
        <Alert kind="info">Broadcasts are sent by the bot to members who have started the bot. Plain text and basic markdown (*bold*, _italic_, [link](url)) are supported. Never include promises of cash value or deposits: QUANT rewards are virtual and have no cash value.</Alert>
        <Field label="Title"><input className="admin-input" value={f.title} onChange={(e) => set("title", e.target.value)} maxLength={120} /></Field>
        <Field label="Message (markdown, up to 3800 characters)"><textarea className="admin-input" rows={7} value={f.content} onChange={(e) => set("content", e.target.value)} maxLength={3800} /></Field>
        <Field label="Image URL (optional)"><input className="admin-input" value={f.imageUrl} onChange={(e) => set("imageUrl", e.target.value)} placeholder="https://…" /></Field>
        <div>
          <p className="label">Buttons (up to 3)</p>
          <div className="space-y-2">
            {f.buttons.map((b, i) => (
              <div key={i} className="flex gap-2">
                <input className="admin-input" placeholder="Button text" value={b.text} onChange={(e) => updateButton(i, { text: e.target.value })} aria-label="Button text" />
                <input className="admin-input" placeholder="https://…" value={b.url} onChange={(e) => updateButton(i, { url: e.target.value })} aria-label="Button URL" />
                <button className="admin-btn" onClick={() => set("buttons", f.buttons.filter((_, j) => j !== i))} aria-label="Remove button">✕</button>
              </div>
            ))}
            {f.buttons.length < 3 ? <button className="admin-btn" onClick={() => set("buttons", [...f.buttons, { text: "", url: "" }])}>Add button</button> : null}
          </div>
        </div>
        <div>
          <p className="label">Audience</p>
          <div className="grid gap-1.5 sm:grid-cols-2">
            {SEGMENTS.map(([k, l]) => (
              <label key={k} className="flex items-center gap-2 text-sm">
                <input type="checkbox" className="accent-[#C4FF3D]" checked={f.segments.includes(k)} onChange={(e) => set("segments", e.target.checked ? (k === "all" ? ["all"] : [...f.segments.filter((s) => s !== "all"), k]) : f.segments.filter((s) => s !== k))} />
                {l}
              </label>
            ))}
          </div>
          <p className="mt-2 text-xs text-muted">Estimated reach: <span className="font-semibold text-text">{aud ? pts(aud.count) : "…"}</span> members (excludes suspended members, and members who blocked the bot).</p>
        </div>
        <Field label="Exclude user IDs (optional, comma separated)"><input className="admin-input font-mono text-xs" value={f.exclude} onChange={(e) => set("exclude", e.target.value)} /></Field>
        <Field label="Schedule for (optional)"><input type="datetime-local" className="admin-input" value={f.scheduledAt} onChange={(e) => set("scheduledAt", e.target.value)} /></Field>
      </div>
      <ConfirmModal open={when === "now"} title="Send this broadcast now?" body={`It will go to about ${aud ? pts(aud.count) : "the selected"} members. You can pause or cancel after sending starts.`} confirmLabel="Send now" busy={busy} onClose={() => setWhen(null)} onConfirm={() => save("send_now")} />
      <ConfirmModal open={confirmCancel} title="Schedule this broadcast?" body={f.scheduledAt ? `It will be sent at ${fmtDate(new Date(f.scheduledAt).toISOString())}.` : "Pick a future date and time first."} confirmLabel="Schedule" busy={busy} onClose={() => setConfirmCancel(false)} onConfirm={() => save("schedule")} />
    </Modal>
  );
}

function BroadcastsInner() {
  const sp = useSearchParams();
  const [sel, setSel] = useState<string | null>(sp.get("id"));
  const [status, setStatus] = useState("all");
  const [page, setPage] = useState(1);
  const [composer, setComposer] = useState<null | "new" | B>(null);
  const [confirm, setConfirm] = useState<null | "send" | "pause" | "resume" | "cancel" | "retry" | "test">(null);
  const [msg, setMsg] = useState<{ k: "ok" | "error"; t: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const { data: list, error: listErr, reload: reloadList } = useApi<{ items: B[]; total: number }>(`/api/admin/broadcasts?status=${status}&page=${page}`);
  const { data: d, error: dErr, reload: reloadDetail } = useApi<Detail>(sel ? `/api/admin/broadcasts/${sel}` : null);

  useEffect(() => {
    if (!sel) return;
    const t = setInterval(() => {
      if (d && (d.status === "SENDING" || d.status === "QUEUED" || d.status === "SCHEDULED")) void reloadDetail();
    }, 4000);
    return () => clearInterval(t);
  }, [sel, d?.status, reloadDetail]);

  const doAction = async (action: "queue" | "pause" | "resume" | "cancel" | "retry" | "test") => {
    if (!sel) return;
    setBusy(true);
    setMsg(null);
    try {
      const r = await api<{ queued?: number; message?: string }>(`/api/admin/broadcasts/${sel}/action`, { method: "POST", body: { action } });
      setMsg({ k: "ok", t: action === "retry" ? `${r.queued ?? 0} failed recipients queued for retry.` : action === "test" ? r.message ?? "Test queued." : "Done." });
      setConfirm(null);
      await Promise.all([reloadDetail(), reloadList()]);
    } catch (e) {
      setMsg({ k: "error", t: errMsg(e) });
    } finally {
      setBusy(false);
    }
  };

  const total = d ? Object.values(d.counts).reduce((a, b) => a + b, 0) : 0;
  const done = d ? (d.counts.SENT ?? 0) + (d.counts.FAILED ?? 0) + (d.counts.BLOCKED ?? 0) : 0;
  const canEdit = d && d.status === "DRAFT";

  return (
    <>
      <PageHeader eyebrow="Engagement" title="Broadcasts" sub="Send announcements through the bot. Messages are queued in the database and delivered by the bot worker with retries; the bot must be running." actions={<button className="admin-btn-primary" onClick={() => setComposer("new")}>New broadcast</button>} />
      {msg ? <div className="mb-4"><Alert kind={msg.k}>{msg.t}</Alert></div> : null}
      <div className="grid gap-4 lg:grid-cols-[340px_1fr]">
        <div className="space-y-3">
          <div className="card p-3">
            <select className="admin-input" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} aria-label="Status">
              {["all", "DRAFT", "SCHEDULED", "QUEUED", "SENDING", "PAUSED", "SENT", "CANCELLED", "FAILED"].map((s) => <option key={s} value={s}>{s === "all" ? "All statuses" : s.toLowerCase()}</option>)}
            </select>
          </div>
          {listErr ? <Alert kind="error">{listErr}</Alert> : null}
          {!list ? <Loading rows={4} /> : list.items.length === 0 ? <Empty>No broadcasts yet.</Empty> : (
            <ul className="space-y-2">
              {list.items.map((b) => (
                <li key={b.id}>
                  <button onClick={() => setSel(b.id)} className={`w-full rounded-md border p-3 text-left transition ${sel === b.id ? "border-mint/50 bg-mint/5" : "border-white/[0.06] bg-white/[0.02] hover:border-white/20"}`}>
                    <div className="flex items-start justify-between gap-2">
                      <span className="line-clamp-2 text-sm font-medium">{b.title}</span>
                      <Tag value={b.status} />
                    </div>
                    <p className="mt-1 text-xs text-muted">{b.sentCount}/{b.targetCount} sent · {timeAgo(b.createdAt)}</p>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {list && list.total > 20 ? <button className="admin-btn w-full" onClick={() => setPage((p) => p + 1)} disabled={page * 20 >= list.total}>Load more</button> : null}
        </div>

        <div className="card min-h-[300px] p-5">
          {!sel ? <Empty>Select a broadcast to view delivery progress.</Empty> : dErr ? <Alert kind="error">{dErr}</Alert> : !d ? <Loading /> : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="font-display text-lg font-semibold">{d.title}</h2>
                  <p className="text-xs text-muted">Created {fmtDate(d.createdAt)}{d.scheduledAt ? ` · scheduled ${fmtDate(d.scheduledAt)}` : ""}{d.startedAt ? ` · started ${fmtDate(d.startedAt)}` : ""}</p>
                </div>
                <Tag value={d.status} />
              </div>
              <div>
                <div className="mb-1 flex justify-between text-xs text-muted"><span>{done} of {total} processed</span><span>{d.counts.SENT ?? 0} sent · {d.counts.FAILED ?? 0} failed · {d.counts.BLOCKED ?? 0} blocked</span></div>
                <ProgressBar value={total ? (done / total) * 100 : 0} />
              </div>
              <div className="card-2 whitespace-pre-wrap p-4 text-sm">{d.content}</div>
              {d.buttons?.length ? <div className="flex flex-wrap gap-2">{d.buttons.map((b, i) => <span key={i} className="chip">{b.text}</span>)}</div> : null}
              <p className="text-xs text-muted">Audience: {(d.audience.segments ?? []).join(", ") || "user list"}{(d.audience.excludeIds?.length ?? 0) > 0 ? ` · ${d.audience.excludeIds!.length} excluded` : ""}</p>
              <div className="flex flex-wrap gap-2 border-t border-white/[0.06] pt-4">
                {canEdit ? <button className="admin-btn" onClick={() => setComposer(d)}>Edit draft</button> : null}
                {(d.status === "DRAFT" || d.status === "SCHEDULED") ? <button className="admin-btn-primary" onClick={() => setConfirm("send")}>{d.status === "SCHEDULED" ? "Send now" : "Send"}</button> : null}
                {(d.status === "QUEUED" || d.status === "SCHEDULED" || d.status === "SENDING") ? <button className="admin-btn" onClick={() => setConfirm("pause")}>Pause</button> : null}
                {d.status === "PAUSED" ? <button className="admin-btn-primary" onClick={() => setConfirm("resume")}>Resume</button> : null}
                {(d.status === "SENDING" || d.status === "PAUSED" || d.status === "SENT" || d.status === "FAILED") && (d.counts.FAILED ?? 0) > 0 ? <button className="admin-btn" onClick={() => setConfirm("retry")}>Retry failed</button> : null}
                {["DRAFT", "QUEUED", "SCHEDULED", "SENDING", "PAUSED"].includes(d.status) ? <button className="admin-btn-danger" onClick={() => setConfirm("cancel")}>Cancel</button> : null}
                <button className="admin-btn" onClick={() => setConfirm("test")}>Send test to me</button>
              </div>
              {d.failures.length ? (
                <div>
                  <p className="eyebrow mb-2">Recent failures</p>
                  <ul className="space-y-1 text-xs text-muted">
                    {d.failures.map((f) => <li key={f.id} className="flex justify-between gap-3"><span className="truncate">{f.user.firstName ?? f.user.username ?? f.user.id}</span><span className="shrink-0">{f.status.toLowerCase()} · {f.error ?? "unknown error"}</span></li>)}
                  </ul>
                </div>
              ) : null}
              {d.status === "DRAFT" && d.targetCount === 0 ? <Alert kind="info">This draft hasn't resolved its audience yet. Audience is resolved when you send or schedule.</Alert> : null}
            </div>
          )}
        </div>
      </div>

      {composer ? <Composer draft={composer === "new" ? null : composer} onDone={(id, m) => { setComposer(null); setSel(id); setMsg({ k: "ok", t: m }); void reloadList(); }} onClose={() => setComposer(null)} /> : null}

      <ConfirmModal open={confirm !== null} title={confirm === "cancel" ? "Cancel this broadcast?" : confirm === "send" ? "Send now?" : confirm === "test" ? "Send a test to yourself?" : confirm === "retry" ? "Retry failed recipients?" : confirm === "pause" ? "Pause sending?" : "Resume sending?"} body={<p>{confirm === "cancel" ? "Recipients who haven't received it yet will not get it. This cannot be undone." : confirm === "test" ? "A copy is sent to your Telegram via the bot (requires your Telegram ID on your staff profile)." : "The bot worker will process this broadcast."}</p>} danger={confirm === "cancel"} busy={busy} confirmLabel={confirm === "cancel" ? "Cancel broadcast" : confirm === "send" ? "Send" : "Confirm"} onClose={() => setConfirm(null)} onConfirm={() => { if (!confirm) return; if (confirm === "send") void doAction("queue"); else void doAction(confirm); }} />
    </>
  );
}

export default function BroadcastsPage() {
  return (
    <Suspense fallback={<Loading />}>
      <BroadcastsInner />
    </Suspense>
  );
}
