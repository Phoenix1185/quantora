"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { api, fmtDate, timeAgo } from "@/lib/client";
import { errMsg, qs, useApi } from "@/components/admin/hooks";
import { Alert, Empty, Field, Loading, PageHeader, Pager, Tag } from "@/components/admin/ui";

interface T {
  id: string;
  subject: string;
  status: string;
  priority: string;
  lastMessageAt: string;
  user: { id: string; username: string | null; firstName: string | null; status: string };
  messages: { body: string; fromUser: boolean }[];
}
interface TicketDetail extends Omit<T, "messages"> {
  assignedToId: string | null;
  createdAt: string;
  user: T["user"] & { lastName: string | null; telegramId: string; createdAt: string; qualifiedAt: string | null; referralCode: string };
  messages: { id: string; body: string; fromUser: boolean; createdAt: string; adminId: string | null; userId: string | null }[];
}
const STATUSES = ["OPEN", "PENDING", "RESOLVED", "CLOSED"];
const PRIORITIES = ["LOW", "NORMAL", "HIGH", "URGENT"];

function SupportInner() {
  const sp = useSearchParams();
  const [status, setStatus] = useState("open");
  const [priority, setPriority] = useState("all");
  const [q, setQ] = useState("");
  const [applied, setApplied] = useState("");
  const [page, setPage] = useState(1);
  const [sel, setSel] = useState<string | null>(sp.get("id"));
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ k: "ok" | "error"; t: string } | null>(null);
  const { data: me } = useApi<{ admin: { id: string } }>("/api/admin/me");
  const statusQ = status === "open" ? undefined : status;
  const openOnly = status === "open";
  const { data: list, error: listErr, reload: reloadList } = useApi<{ items: T[]; total: number; counts: Record<string, number> }>(
    `/api/admin/support${qs({ status: openOnly ? undefined : statusQ, priority: priority === "all" ? undefined : priority, q: applied, page })}`,
    [status, priority, applied, page]
  );
  const { data: t, error: tErr, reload: reloadTicket } = useApi<TicketDetail>(sel ? `/api/admin/support/${sel}` : null);

  useEffect(() => {
    const i = setInterval(() => void reloadList(), 10000);
    return () => clearInterval(i);
  }, [reloadList]);

  useEffect(() => {
    if (!sel) return;
    const i = setInterval(() => void reloadTicket(), 15000);
    return () => clearInterval(i);
  }, [sel, reloadTicket]);

  const patch = async (p: Record<string, unknown>, ok = "Ticket updated.") => {
    if (!sel) return;
    setBusy(true);
    setMsg(null);
    try {
      await api(`/api/admin/support/${sel}`, { method: "PATCH", body: p });
      setMsg({ k: "ok", t: ok });
      await reloadTicket();
      await reloadList();
    } catch (e) {
      setMsg({ k: "error", t: errMsg(e) });
    } finally {
      setBusy(false);
    }
  };
  const sendReply = async () => {
    if (!sel) return;
    setBusy(true);
    setMsg(null);
    try {
      await api(`/api/admin/support/${sel}/reply`, { method: "POST", body: { message: reply } });
      setReply("");
      await reloadTicket();
      await reloadList();
      setMsg({ k: "ok", t: "Reply sent to the member." });
    } catch (e) {
      setMsg({ k: "error", t: errMsg(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader eyebrow="People" title="Support inbox" sub="Messages from members via the Mini App or the bot. Replies are delivered by the bot and kept in the thread. Never ask for passwords, seed phrases or payments." />
      <div className="grid gap-4 lg:grid-cols-[360px_1fr]">
        <div className="space-y-3">
          <div className="card space-y-2 p-3">
            <div className="flex gap-2">
              <select className="admin-input" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} aria-label="Status">
                <option value="open">Open + pending</option>
                {STATUSES.map((s) => <option key={s} value={s}>{s.toLowerCase()}</option>)}
              </select>
              <select className="admin-input" value={priority} onChange={(e) => { setPriority(e.target.value); setPage(1); }} aria-label="Priority">
                <option value="all">Any priority</option>
                {PRIORITIES.map((s) => <option key={s} value={s}>{s.toLowerCase()}</option>)}
              </select>
            </div>
            <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); setApplied(q.trim()); setPage(1); }}>
              <input className="admin-input flex-1" placeholder="Search subject or @user" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search tickets" />
              <button className="admin-btn">Go</button>
            </form>
          </div>
          {listErr ? <Alert kind="error">{listErr}</Alert> : null}
          {!list ? <Loading rows={4} /> : list.items.length === 0 ? <Empty>No tickets here.</Empty> : (
            <ul className="space-y-2">
              {list.items.map((i) => (
                <li key={i.id}>
                  <button onClick={() => setSel(i.id)} className={`w-full rounded-md border p-3 text-left transition ${sel === i.id ? "border-mint/50 bg-mint/5" : "border-white/[0.06] bg-white/[0.02] hover:border-white/20"}`}>
                    <div className="flex items-start justify-between gap-2"><span className="line-clamp-1 text-sm font-medium">{i.subject}</span><Tag value={i.priority} /></div>
                    <p className="mt-1 line-clamp-1 text-xs text-muted">{i.user.firstName ?? i.user.username ?? "Member"}: {i.messages[0]?.body ?? ""}</p>
                    <p className="mt-1 text-[11px] text-muted"><Tag value={i.status} /> · {timeAgo(i.lastMessageAt)}</p>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {list ? <Pager page={page} total={list.total} pageSize={25} onChange={setPage} /> : null}
        </div>

        <div className="card min-h-[320px] p-5">
          {!sel ? <Empty>Select a ticket.</Empty> : tErr ? <Alert kind="error">{tErr}</Alert> : !t ? <Loading /> : (
            <div className="flex h-full flex-col">
              <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="font-display text-lg font-semibold">{t.subject}</h2>
                  <p className="text-xs text-muted">
                    <Link href={`/admin/users/${t.user.id}`} className="text-mint hover:underline">{t.user.firstName ?? t.user.username ?? "Member"}</Link>
                    {t.user.username ? ` @${t.user.username}` : ""} · opened {fmtDate(t.createdAt)}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <select className="admin-input w-auto" value={t.status} disabled={busy} onChange={(e) => patch({ status: e.target.value }, "Status updated.")} aria-label="Ticket status">
                    {STATUSES.map((s) => <option key={s} value={s}>{s.toLowerCase()}</option>)}
                  </select>
                  <select className="admin-input w-auto" value={t.priority} disabled={busy} onChange={(e) => patch({ priority: e.target.value }, "Priority updated.")} aria-label="Ticket priority">
                    {PRIORITIES.map((s) => <option key={s} value={s}>{s.toLowerCase()}</option>)}
                  </select>
                  {me && t.assignedToId !== me.admin.id ? <button className="admin-btn" disabled={busy} onClick={() => patch({ assignedToId: me.admin.id }, "Assigned to you.")}>Assign to me</button> : null}
                  {t.assignedToId && me && t.assignedToId === me.admin.id ? <button className="admin-btn" disabled={busy} onClick={() => patch({ assignedToId: null }, "Unassigned.")}>Unassign</button> : null}
                </div>
              </div>
              {msg ? <div className="mb-3"><Alert kind={msg.k}>{msg.t}</Alert></div> : null}
              <div className="flex-1 space-y-3 overflow-y-auto rounded-md border border-white/[0.06] bg-black/20 p-4">
                {t.messages.map((m) => (
                  <div key={m.id} className={`flex ${m.fromUser ? "justify-start" : "justify-end"}`}>
                    <div className={`max-w-[85%] rounded-lg px-3.5 py-2.5 text-sm ${m.fromUser ? "bg-white/[0.06]" : "bg-mint/15 text-text"}`}>
                      <p className="whitespace-pre-wrap break-words">{m.body}</p>
                      <p className={`mt-1 text-[10px] ${m.fromUser ? "text-muted" : "text-mint"}`}>{m.fromUser ? "Member" : "Staff"} · {fmtDate(m.createdAt)}</p>
                    </div>
                  </div>
                ))}
              </div>
              <div className="mt-3">
                <Field label="Reply">
                  <textarea className="admin-input" rows={3} maxLength={2000} value={reply} onChange={(e) => setReply(e.target.value)} placeholder="Write a helpful reply…" />
                </Field>
                <div className="mt-2 flex justify-end gap-2">
                  <button className="admin-btn" disabled={busy} onClick={() => { if (t.status === "OPEN") void patch({ status: "PENDING" }); }}>Mark pending</button>
                  <button className="admin-btn-primary" disabled={busy || reply.trim().length < 2} onClick={sendReply}>{busy ? "Sending…" : "Send reply"}</button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </>
  );
}

export default function SupportPage() {
  return (
    <Suspense fallback={<Loading />}>
      <SupportInner />
    </Suspense>
  );
}
