"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, fmtDate, pts, timeAgo } from "@/lib/client";
import { openLink } from "@/lib/telegram";
import type { HistoryEntry, SupportTicket } from "@/lib/types";
import { useApp } from "./appContext";
import { Avatar, CopyButton, Disclaimer, IconBot, IconCheck, IconExternal, IconSend, SectionTitle, Sheet, Skeleton, Spinner, StatusBadge, useToast } from "./ui";

const KIND_LABEL: Record<string, string> = {
  WELCOME_GIFT: "Welcome gift",
  DAILY_GIFT: "Daily gift",
  PROMO_GIFT: "Promo code",
  CAMPAIGN_GIFT: "Gift drop",
  FARM_CLAIM: "Farm claim",
  TASK_REWARD: "Task reward",
  REFERRAL_REWARD: "Referral bonus",
  ADMIN_CREDIT: "Staff credit",
  ADMIN_DEBIT: "Staff debit",
  ADMIN_FREEZE: "Frozen by staff",
  ADMIN_UNFREEZE: "Unfrozen",
};

export function AccountSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { profile, go } = useApp();
  const toast = useToast();
  const [view, setView] = useState<"home" | "history" | "support">("home");
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [ticket, setTicket] = useState<SupportTicket | null | undefined>(undefined);
  const [msg, setMsg] = useState("");
  const [sending, setSending] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) setView("home");
  }, [open]);

  const loadHistory = useCallback(async (next?: string) => {
    setLoadingHistory(true);
    try {
      const r = await api<{ items: HistoryEntry[]; nextCursor: string | null }>(`/api/me/history${next ? `?cursor=${next}` : ""}`);
      setHistory((h) => (next ? [...h, ...r.items] : r.items));
      setCursor(r.nextCursor);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not load history", "error");
    } finally {
      setLoadingHistory(false);
    }
  }, [toast]);

  const loadSupport = useCallback(async () => {
    try {
      const r = await api<{ ticket: SupportTicket | null }>("/api/me/support");
      setTicket(r.ticket);
    } catch {
      setTicket(null);
    }
  }, []);

  useEffect(() => {
    if (open && view === "history" && history.length === 0) void loadHistory();
    if (open && view === "support") void loadSupport();
  }, [open, view, history.length, loadHistory, loadSupport]);

  useEffect(() => {
    if (view === "support") endRef.current?.scrollIntoView({ block: "end" });
  }, [ticket, view]);

  async function sendMessage(e: React.FormEvent) {
    e.preventDefault();
    if (!msg.trim() || sending) return;
    setSending(true);
    try {
      const r = await api<{ ticket: SupportTicket }>("/api/me/support", { body: { message: msg } });
      setTicket(r.ticket);
      setMsg("");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not send", "error");
    } finally {
      setSending(false);
    }
  }

  const title = view === "home" ? "Your account" : view === "history" ? "Points history" : "Help & support";

  return (
    <Sheet open={open} onClose={onClose} title={title}>
      {view !== "home" ? (
        <button className="mb-3 text-xs font-medium text-mint" onClick={() => setView("home")}>
          ← Back
        </button>
      ) : null}

      {view === "home" ? (
        <div className="space-y-4">
          <div className="flex items-center gap-3">
            <Avatar src={profile.photoUrl} name={profile.displayName} size={56} />
            <div className="min-w-0 flex-1">
              <p className="truncate font-semibold">{profile.displayName}</p>
              <p className="truncate text-xs text-muted">
                {profile.username ? `@${profile.username}` : `ID ${profile.telegramId}`}
                {profile.isDemo ? " · demo account" : ""}
              </p>
              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                <StatusBadge status={profile.status} />
                <span className="chip-violet">Lv {profile.agent.level} · {profile.agent.name}</span>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div className="stat">
              <p className="stat-value text-lg">{pts(profile.balances.main)}</p>
              <p className="stat-label">Available</p>
            </div>
            <div className="stat">
              <p className="stat-value text-lg">{pts(profile.balances.frozen)}</p>
              <p className="stat-label">Frozen</p>
            </div>
            <div className="stat">
              <p className="stat-value text-lg">{pts(profile.lifetimeEarned)}</p>
              <p className="stat-label">Lifetime earned</p>
            </div>
          </div>

          <div className="rounded-md border border-white/[0.06] bg-white/[0.02] p-4">
            <p className="text-[11px] uppercase tracking-wider text-muted">Your referral link</p>
            <p className="mt-1 truncate text-sm">{profile.referralLink}</p>
            <div className="mt-2 flex gap-2">
              <CopyButton text={profile.referralLink} label="Copy" />
              <button
                className="btn-ghost btn-sm"
                onClick={() => {
                  onClose();
                  go("friends");
                }}
              >
                {profile.referralCount} invited · view circle
              </button>
            </div>
          </div>

          <div className="divide-y divide-white/[0.06] overflow-hidden rounded-md border border-white/[0.06]">
            <Row label="Points history" onClick={() => setView("history")} />
            <Row label="Help & support" onClick={() => setView("support")} />
            <Row label="Open bot chat" onClick={() => openLink(`https://t.me/${profile.botUsername}`)} external />
            <Row label="How points work & legal" onClick={() => openLink("/legal")} external />
            <Row label="Member since" value={fmtDate(profile.createdAt, false)} />
          </div>

          {profile.isDemo ? (
            <button
              className="btn-ghost w-full"
              onClick={async () => {
                await api("/api/auth/logout", { method: "POST" }).catch(() => null);
                window.location.reload();
              }}
            >
              Exit demo account
            </button>
          ) : null}

          <Disclaimer />
        </div>
      ) : null}

      {view === "history" ? (
        <div>
          <SectionTitle eyebrow="Ledger" title="Every points movement" />
          {loadingHistory && history.length === 0 ? <Skeleton className="h-32 w-full" /> : null}
          {!loadingHistory && history.length === 0 ? <p className="rounded-md border border-dashed border-white/10 p-5 text-center text-sm text-muted">No movements yet.</p> : null}
          <ul className="divide-y divide-white/[0.05] overflow-hidden rounded-md border border-white/[0.06]">
            {history.map((h) => {
              const n = Number(h.delta);
              return (
                <li key={h.id} className="flex items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{KIND_LABEL[h.kind] ?? h.kind.replace(/_/g, " ").toLowerCase()}</p>
                    <p className="text-[11px] text-muted">
                      {timeAgo(h.createdAt)} · {fmtDate(h.createdAt)}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className={`text-sm font-semibold tabular-nums ${n >= 0 ? "text-mint" : "text-muted"}`}>
                      {n >= 0 ? "+" : ""}
                      {pts(h.delta)}
                    </p>
                    <p className="text-[10px] text-muted tabular-nums">bal {pts(h.balanceAfter)}</p>
                  </div>
                </li>
              );
            })}
          </ul>
          {cursor ? (
            <button className="btn-ghost mt-3 w-full" disabled={loadingHistory} onClick={() => void loadHistory(cursor)}>
              {loadingHistory ? <Spinner size={16} /> : null} Load more
            </button>
          ) : null}
        </div>
      ) : null}

      {view === "support" ? (
        <div className="flex flex-col">
          <div className="mb-3 flex items-center justify-between">
            <p className="text-xs text-muted">Messages are answered by our staff, usually within a day.</p>
            {ticket ? <StatusBadge status={ticket.status} /> : null}
          </div>
          <div className="min-h-[220px] space-y-2.5 overflow-y-auto rounded-md border border-white/[0.06] bg-ink/40 p-3" aria-live="polite">
            {ticket === undefined ? <Skeleton className="h-16 w-3/4" /> : null}
            {ticket === null ? (
              <div className="flex flex-col items-center gap-2 py-10 text-center">
                <IconBot size={30} className="text-mint" />
                <p className="text-sm font-medium">Hi {profile.displayName.split(" ")[0]}!</p>
                <p className="max-w-xs text-xs text-muted">Ask us anything about your points, tasks or account. We never ask for passwords or payment details.</p>
              </div>
            ) : null}
            {ticket?.messages.map((m) => (
              <div key={m.id} className={`flex ${m.fromUser ? "justify-end" : "justify-start"}`}>
                <div className={`max-w-[82%] rounded-2xl px-3.5 py-2.5 text-sm ${m.fromUser ? "rounded-br-sm bg-mint text-ink" : "rounded-bl-sm border border-white/10 bg-surface2"}`}>
                  <p className="whitespace-pre-wrap break-words">{m.body}</p>
                  <p className={`mt-1 text-[10px] ${m.fromUser ? "text-ink/60" : "text-muted"}`}>{new Date(m.createdAt).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}</p>
                </div>
              </div>
            ))}
            {ticket?.status === "CLOSED" ? (
              <p className="flex items-center justify-center gap-1.5 pt-2 text-xs text-muted">
                <IconCheck size={13} /> This ticket is closed. Send a message to open a new one.
              </p>
            ) : null}
            <div ref={endRef} />
          </div>
          <form onSubmit={sendMessage} className="mt-3 flex items-end gap-2">
            <textarea className="input max-h-32 min-h-[46px] flex-1 resize-none py-3" rows={1} maxLength={2000} placeholder="Type your message…" value={msg} onChange={(e) => setMsg(e.target.value)} aria-label="Message" />
            <button className="btn-primary px-4" type="submit" disabled={!msg.trim() || sending} aria-label="Send">
              {sending ? <Spinner size={16} /> : <IconSend size={18} />}
            </button>
          </form>
          <p className="mt-2 flex items-center gap-1.5 text-[11px] text-muted">
            <IconExternal size={12} /> You'll also get our replies in the Telegram chat.
          </p>
        </div>
      ) : null}
    </Sheet>
  );
}

function Row({ label, value, onClick, external }: { label: string; value?: string; onClick?: () => void; external?: boolean }) {
  const content = (
    <>
      <span className="text-sm">{label}</span>
      {value ? <span className="text-sm text-muted">{value}</span> : external ? <IconExternal size={15} className="text-muted" /> : <span className="text-muted">›</span>}
    </>
  );
  if (!onClick) return <div className="flex items-center justify-between px-4 py-3.5">{content}</div>;
  return (
    <button className="flex w-full items-center justify-between px-4 py-3.5 text-left transition hover:bg-white/[0.03]" onClick={onClick}>
      {content}
    </button>
  );
}
