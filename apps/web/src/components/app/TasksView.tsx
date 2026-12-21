"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { api, fmtDate, qpts, timeAgo } from "@/lib/client";
import { haptic, openLink } from "@/lib/telegram";
import type { MySubmission, UserTask } from "@/lib/types";
import { useApp } from "./appContext";
import {
  Disclaimer,
  EmptyState,
  IconCheck,
  IconChevron,
  IconClock,
  IconExternal,
  IconLock,
  IconTasks,
  SectionTitle,
  Sheet,
  Skeleton,
  Spinner,
  StatusBadge,
  useToast,
} from "./ui";

type Filter = "available" | "mine";

export function TasksView() {
  const { refresh } = useApp();
  const [tasks, setTasks] = useState<UserTask[] | null>(null);
  const [subs, setSubs] = useState<MySubmission[]>([]);
  const [filter, setFilter] = useState<Filter>("available");
  const [open, setOpen] = useState<UserTask | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await api<{ tasks: UserTask[]; submissions: MySubmission[] }>("/api/tasks");
      setTasks(r.tasks);
      setSubs(r.submissions);
      setErr(null);
      if (open) setOpen(r.tasks.find((t) => t.id === open.id) ?? null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not load tasks");
      setTasks((t) => t ?? []);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const sorted = useMemo(() => {
    if (!tasks) return [];
    return [...tasks].sort((a, b) => Number(a.canSubmit) - Number(b.canSubmit) || Number(a.reward) * -1 + Number(b.reward) || Number(b.isCompulsory) - Number(a.isCompulsory));
  }, [tasks]);

  const openTasks = tasks?.filter((t) => !t.approvedByUser || t.approvedByUser < t.perUserLimit) ?? [];

  return (
    <div className="space-y-5">
      <section className="card p-5">
        <p className="eyebrow">Quests</p>
        <h1 className="mt-1 text-2xl font-bold">Complete tasks, earn QUANT</h1>
        <p className="mt-1.5 text-sm text-muted">Simple, verifiable actions. Points are credited once our checks pass. No payments, no deposits.</p>
        <div className="mt-4 flex min-w-0 gap-1 rounded-full border border-white/10 bg-ink/50 p-1" role="tablist">
          {(["available", "mine"] as Filter[]).map((f) => (
            <button
              key={f}
              role="tab"
              aria-selected={filter === f}
              className={`min-w-0 flex-1 break-words rounded-full px-2 py-2 text-center text-xs font-semibold leading-tight transition sm:px-3 sm:text-sm ${filter === f ? "bg-mint text-ink" : "text-muted hover:text-text"}`}
              onClick={() => setFilter(f)}
            >
              {f === "available" ? `Available (${openTasks.length})` : `My submissions (${subs.length})`}
            </button>
          ))}
        </div>
      </section>

      {err ? (
        <div className="rounded-md border border-danger/30 bg-danger/10 p-3 text-sm text-danger">
          {err} <button className="underline" onClick={() => void load()}>Retry</button>
        </div>
      ) : null}

      {filter === "available" ? (
        tasks === null ? (
          <div className="space-y-3">
            <Skeleton className="h-28 w-full" />
            <Skeleton className="h-28 w-full" />
          </div>
        ) : sorted.length === 0 ? (
          <EmptyState icon={<IconTasks size={32} />} title="No tasks yet" body="New tasks land here regularly. Check back soon or keep farming in the meantime." />
        ) : (
          <ul className="space-y-3">
            {sorted.map((t) => (
              <TaskCard key={t.id} t={t} onOpen={() => setOpen(t)} />
            ))}
          </ul>
        )
      ) : subs.length === 0 ? (
        <EmptyState icon={<IconClock size={32} />} title="Nothing submitted yet" body="When you submit a task it appears here with its review status." />
      ) : (
        <ul className="space-y-2.5">
          {subs.map((s) => (
            <li key={s.id} className="card-2 p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <p className="break-words text-sm font-medium [overflow-wrap:anywhere]">{s.task.title}</p>
                  <p className="text-[11px] text-muted">
                    Attempt {s.attempt} · {timeAgo(s.createdAt)} · +{qpts(s.task.reward)} QUANT
                  </p>
                </div>
                <StatusBadge status={s.status} />
              </div>
              {s.reviewNote ? <p className="mt-2 rounded-md bg-white/[0.03] px-3 py-2 text-xs text-muted">Reviewer: {s.reviewNote}</p> : null}
            </li>
          ))}
        </ul>
      )}

      <Disclaimer />
      <TaskSheet task={open} onClose={() => setOpen(null)} onDone={async () => { await load(); await refresh(); }} />
    </div>
  );
}

function TaskCard({ t, onOpen }: { t: UserTask; onOpen: () => void }) {
  const done = t.approvedByUser >= t.perUserLimit;
  const full = t.totalSlots !== null && t.approvedCount >= t.totalSlots;
  return (
    <li>
      <button onClick={onOpen} className={`card block w-full min-w-0 p-4 text-left transition hover:border-mint/25 ${done ? "opacity-70" : ""}`}>
        <div className="flex items-start gap-3">
          <span className={`mt-0.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-md ${done ? "bg-mint/15 text-mint" : "bg-white/[0.05] text-[#b9d4ff]"}`}>
            {done ? <IconCheck size={20} /> : <IconTasks size={20} />}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 flex-col gap-1 sm:flex-row sm:items-start sm:justify-between sm:gap-2">
              <p className="min-w-0 break-words text-sm font-semibold leading-snug [overflow-wrap:anywhere]">{t.title}</p>
              <span className="min-w-0 max-w-full break-words text-left font-display text-xs font-bold tabular-nums text-mint [overflow-wrap:anywhere] sm:max-w-[40%] sm:shrink-0 sm:whitespace-nowrap sm:text-right sm:text-sm">+{qpts(t.reward)}</span>
            </div>
            <p className="mt-0.5 line-clamp-2 break-words text-xs leading-relaxed text-muted [overflow-wrap:anywhere]">{t.description}</p>
            <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
              <span className="chip">{t.verificationLabel}</span>
              {t.isCompulsory ? <span className="chip-violet">Required</span> : null}
              {t.pending ? <StatusBadge status={t.lastStatus ?? "SUBMITTED"} /> : null}
              {t.lastStatus === "REJECTED" && !t.pending ? <StatusBadge status="REJECTED" /> : null}
              {t.slotsLeft !== null ? <span className="chip">{t.slotsLeft} left</span> : null}
              {done ? <span className="chip-mint">Completed</span> : null}
              {!done && full ? <span className="chip-gold">Full</span> : null}
              {t.perUserLimit > 1 && !done ? <span className="chip">{t.approvedByUser}/{t.perUserLimit} done</span> : null}
            </div>
          </div>
          <IconChevron size={18} className="mt-2 shrink-0 text-muted" />
        </div>
        {t.totalSlots ? <div className="mt-3 h-1 overflow-hidden rounded-full bg-white/[0.06]"><div className="h-full rounded-full bg-mint/60" style={{ width: `${t.progressPct}%` }} /></div> : null}
      </button>
    </li>
  );
}

function TaskSheet({ task, onClose, onDone }: { task: UserTask | null; onClose: () => void; onDone: () => Promise<void> }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [identifier, setIdentifier] = useState("");
  const [note, setNote] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [visit, setVisit] = useState<{ id: string; url: string; secs: number; started: number } | null>(null);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    setIdentifier("");
    setNote("");
    setFile(null);
    setVisit(null);
  }, [task?.id]);
  useEffect(() => {
    if (!file) {
      setPreview(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  useEffect(() => {
    if (!visit) return;
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [visit]);

  if (!task) return null;
  const done = task.approvedByUser >= task.perUserLimit;
  const full = task.totalSlots !== null && task.approvedCount >= task.totalSlots;
  const disabled = done || full || !task.canSubmit;
  const waitLeft = visit ? Math.max(0, visit.secs - Math.floor((now - visit.started) / 1000)) : 0;

  async function submit(form?: FormData, json?: object) {
    if (!task) return;
    setBusy(true);
    try {
      const r = await api<{ autoApproved: boolean; points: string }>(`/api/tasks/${task.id}/submit`, form ? { form } : { body: json ?? {} });
      haptic("success");
      toast(r.autoApproved ? `Verified! +${qpts(r.points)} QUANT` : "Submitted. We'll review it shortly.", "success");
      onClose();
      await onDone();
    } catch (e) {
      haptic("error");
      toast(e instanceof Error ? e.message : "Could not submit", "error");
    } finally {
      setBusy(false);
    }
  }

  async function start() {
    if (!task) return;
    setBusy(true);
    try {
      const r = await api<{ submissionId: string; destinationUrl: string; verifyAfterSeconds: number }>(`/api/tasks/${task.id}/visit/start`, { method: "POST" });
      setVisit({ id: r.submissionId, url: r.destinationUrl, secs: r.verifyAfterSeconds, started: Date.now() });
      openLink(r.destinationUrl);
      haptic("tap");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not start", "error");
    } finally {
      setBusy(false);
    }
  }

  async function verify() {
    if (!visit) return;
    setBusy(true);
    try {
      const r = await api<{ points: string }>(`/api/visits/${visit.id}/verify`, { method: "POST" });
      haptic("success");
      toast(`Visit verified! +${qpts(r.points)} QUANT`, "success");
      onClose();
      await onDone();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Not verified yet", "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet open={!!task} onClose={onClose} title={task.title}>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <span className="chip-mint">+{qpts(task.reward)} QUANT</span>
        <span className="chip">{task.verificationLabel}</span>
        {task.isCompulsory ? <span className="chip-violet">Required for farm</span> : null}
        {task.endsAt ? <span className="chip">Ends {fmtDate(task.endsAt, false)}</span> : null}
      </div>
      <p className="text-sm leading-relaxed text-muted">{task.description}</p>
      {task.instructions ? <p className="mt-3 break-words whitespace-pre-line rounded-md border border-white/[0.06] bg-white/[0.02] p-3 text-sm leading-relaxed [overflow-wrap:anywhere]">{task.instructions}</p> : null}

      {disabled ? (
        <div className="mt-5 rounded-md border border-white/10 bg-white/[0.03] p-4 text-sm text-muted">
          {done ? "You've already completed this task." : full ? "This task has reached its limit." : task.lockedReason || "This task isn't available right now."}
        </div>
      ) : (
        <div className="mt-5 space-y-4">
          {task.verification === "AUTO_CHANNEL" ? (
            <>
              <p className="text-sm text-muted">1. Join {task.chatLabel || "the channel"}. 2. Come back and tap verify. We check your membership automatically.</p>
              <button className="btn-primary w-full" onClick={() => void submit(undefined, {})} disabled={busy}>
                {busy ? <Spinner size={16} /> : <IconCheck size={18} />} Verify membership
              </button>
            </>
          ) : null}

          {task.verification === "VISIT_LINK" ? (
            <>
              {!visit ? (
                <button className="btn-primary w-full" onClick={() => void start()} disabled={busy}>
                  {busy ? <Spinner size={16} /> : <IconExternal size={18} />} Open link and start timer
                </button>
              ) : (
                <>
                  <button className="btn-ghost w-full" onClick={() => openLink(visit.url)}>
                    <IconExternal size={16} /> Reopen the page
                  </button>
                  <button className="btn-primary w-full" onClick={() => void verify()} disabled={busy || waitLeft > 0}>
                    {busy ? <Spinner size={16} /> : <IconClock size={18} />} {waitLeft > 0 ? `Stay on the page… ${waitLeft}s` : "Verify visit"}
                  </button>
                </>
              )}
              <p className="text-center text-xs text-muted">Keep the page open for at least {visit?.secs ?? 15} seconds.</p>
            </>
          ) : null}

          {task.verification === "PROOF" ? (
            <>
              <div>
                <span className="label">Screenshot proof</span>
                <label className="flex cursor-pointer flex-col items-center gap-2 rounded-md border border-dashed border-white/15 bg-white/[0.02] p-5 text-center text-sm text-muted hover:border-mint/40">
                  <IconTasks size={22} className="text-mint" />
                  {file ? <span className="text-text">{file.name}</span> : <span>Tap to attach an image (PNG, JPG, WEBP · up to 5 MB)</span>}
                  <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="sr-only" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
                </label>
                {preview ? <img src={preview} alt="Proof preview" className="mt-3 max-h-56 w-full rounded-md border border-white/10 object-contain" /> : null}
              </div>
              <div>
                <label className="label" htmlFor="proof-note">Note (optional)</label>
                <textarea id="proof-note" className="input min-h-[72px]" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Anything the reviewer should know" />
              </div>
              <button className="btn-primary w-full" disabled={busy || !file} onClick={() => { const f = new FormData(); if (file) f.append("proof", file); f.append("note", note); void submit(f); }}>
                {busy ? <Spinner size={16} /> : null} Submit proof
              </button>
              <p className="text-center text-xs text-muted">Never share passwords, seed phrases or payment details.</p>
            </>
          ) : null}

          {task.verification === "MANUAL" ? (
            <>
              <div>
                <label className="label" htmlFor="ident">Account or username</label>
                <input id="ident" className="input" maxLength={64} value={identifier} onChange={(e) => setIdentifier(e.target.value)} placeholder="@yourhandle" autoComplete="off" />
              </div>
              <div>
                <label className="label" htmlFor="mnote">Note (optional)</label>
                <textarea id="mnote" className="input min-h-[72px]" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
              </div>
              <button className="btn-primary w-full" disabled={busy || identifier.trim().length < 2} onClick={() => void submit(undefined, { accountIdentifier: identifier, note })}>
                {busy ? <Spinner size={16} /> : <IconLock size={16} />} Submit for review
              </button>
            </>
          ) : null}
        </div>
      )}
    </Sheet>
  );
}
