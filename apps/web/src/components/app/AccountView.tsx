"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { toDataURL } from "qrcode";
import { api, fmtDate, qpts, timeAgo } from "@/lib/client";
import type { HistoryEntry, SupportTicket, UsdtBalance, UsdtWithdrawal } from "@/lib/types";
import { useApp } from "./appContext";
import { Avatar, CopyButton, Disclaimer, IconBot, IconCheck, IconExternal, IconFarm, IconFriends, IconInfo, IconSend, IconTasks, SectionTitle, Sheet, Skeleton, Spinner, StatusBadge, useToast } from "./ui";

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

export function AccountView() {
  const { profile, cfg, go } = useApp();
  const toast = useToast();
  const [view, setView] = useState<"home" | "history" | "support" | "legal">("home");
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [ticket, setTicket] = useState<SupportTicket | null | undefined>(undefined);
  const [referralSummary, setReferralSummary] = useState<{ pointsEarned: string; directCount: number } | null>(null);
  const [depositAddress, setDepositAddress] = useState<string | null>(null);
  const [depositAddressLoading, setDepositAddressLoading] = useState(false);
  const [depositQr, setDepositQr] = useState<string | null>(null);
  const [depositOpen, setDepositOpen] = useState(false);
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [msg, setMsg] = useState("");
  const [sending, setSending] = useState(false);
  const [withdrawalBalance, setWithdrawalBalance] = useState<UsdtBalance | null>(null);
  const [withdrawals, setWithdrawals] = useState<UsdtWithdrawal[]>([]);
  const [withdrawalPolicy, setWithdrawalPolicy] = useState<{ minimumUsdt: string; maximumUsdt: string; feeMode: string; feeAmountUsdt: string; feePercentage: string; remainingDailyCount: number | null; remainingDailyAmount: string | null } | null>(null);
  const [withdrawalAmount, setWithdrawalAmount] = useState("");
  const [withdrawalDestination, setWithdrawalDestination] = useState("");
  const [withdrawalLoading, setWithdrawalLoading] = useState(false);
  const [withdrawalSubmitting, setWithdrawalSubmitting] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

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
    if (new URLSearchParams(window.location.search).get("info") === "legal") setView("legal");
  }, []);

  useEffect(() => {
    if (view === "history" && history.length === 0) void loadHistory();
    if (view === "support") void loadSupport();
  }, [view, history.length, loadHistory, loadSupport]);

  useEffect(() => {
    if (view === "support") endRef.current?.scrollIntoView({ block: "end" });
  }, [ticket, view]);

  useEffect(() => {
    let alive = true;
    void api<{ summary: { pointsEarned: string; directCount: number } }>("/api/me/referrals")
      .then((r) => { if (alive) setReferralSummary(r.summary); })
      .catch(() => undefined);
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    let alive = true;
    setDepositAddressLoading(true);
    void api<{ address: string }>("/api/me/deposit-address")
      .then((r) => { if (alive) setDepositAddress(r.address); })
      .catch(() => { if (alive) setDepositAddress(null); })
      .finally(() => { if (alive) setDepositAddressLoading(false); });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    let alive = true;
    if (!depositAddress) {
      setDepositQr(null);
      return () => { alive = false; };
    }
    void toDataURL(depositAddress, { width: 220, margin: 1, errorCorrectionLevel: "M" })
      .then((url) => { if (alive) setDepositQr(url); })
      .catch(() => { if (alive) setDepositQr(null); });
    return () => { alive = false; };
  }, [depositAddress]);

  const loadWithdrawals = useCallback(async () => {
    setWithdrawalLoading(true);
    try {
      const r = await api<{ balance: UsdtBalance; policy: typeof withdrawalPolicy; items: UsdtWithdrawal[] }>("/api/me/withdrawals");
      setWithdrawalBalance(r.balance);
      setWithdrawals(r.items);
      setWithdrawalPolicy(r.policy);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not load withdrawals", "error");
    } finally { setWithdrawalLoading(false); }
  }, [toast]);

  useEffect(() => { void loadWithdrawals(); }, [loadWithdrawals]);

  async function submitWithdrawal(e: React.FormEvent) {
    e.preventDefault();
    if (!withdrawalAmount.trim() || !withdrawalDestination.trim() || withdrawalSubmitting) return;
    setWithdrawalSubmitting(true);
    try {
      await api("/api/me/withdrawals", { body: { amount: withdrawalAmount.trim(), destination: withdrawalDestination.trim(), network: "BEP20", idempotencyKey: `withdrawal:${crypto.randomUUID()}` } });
      setWithdrawalAmount("");
      setWithdrawalDestination("");
      toast("Withdrawal request submitted for admin review.", "success");
      await loadWithdrawals();
    } catch (e) { toast(e instanceof Error ? e.message : "Could not submit withdrawal", "error"); }
    finally { setWithdrawalSubmitting(false); }
  }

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

  const title = view === "home" ? "Your account" : view === "history" ? "Balance history" : view === "legal" ? "FAQ & legal" : "Help & support";

  return (
    <section className="space-y-4">
      <div className="mb-1">
        <p className="eyebrow">Member profile</p>
        <h1 className="mt-1 text-2xl font-bold">{title}</h1>
      </div>
      {view !== "home" ? (
        <button className="mb-3 text-xs font-medium text-mint" onClick={() => setView("home")}>
          ← Back
        </button>
      ) : null}

      {view === "home" ? (
        <div className="space-y-4">
          <div className="card overflow-hidden p-4">
            <div className="flex items-center gap-3">
              <Avatar src={profile.photoUrl} name={profile.displayName} size={52} />
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold">{profile.displayName}</p>
                <p className="truncate text-xs text-muted">{profile.username ? `@${profile.username}` : `ID ${profile.telegramId}`}</p>
                <div className="mt-1 flex flex-wrap items-center gap-1.5">
                  <StatusBadge status={profile.status} />
                  <span className="chip-violet max-w-full break-words">Lv {profile.agent.level} · {profile.agent.name}</span>
                </div>
              </div>
            </div>
            <div className="mt-4 rounded-2xl bg-gradient-to-br from-[#347dff] to-[#2048b7] p-4">
              <p className="text-[11px] font-semibold uppercase tracking-[0.15em] text-white/70">Account balance</p>
              <p className="mt-1 min-w-0 max-w-full break-words font-display text-[clamp(1rem,5.2vw,1.875rem)] font-extrabold tabular-nums [overflow-wrap:anywhere]">{qpts(profile.balances.total)} <span className="text-sm">QUANT</span></p>
              <p className="mt-1 text-[11px] text-white/70">QUANT account balance</p>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-3">
              <button type="button" className="btn-primary min-h-14 min-w-0 rounded-2xl px-2 text-[11px] font-bold tracking-[0.08em] sm:text-sm" onClick={() => setDepositOpen(true)}>DEPOSIT</button>
              <button type="button" className="btn-ghost min-h-14 min-w-0 rounded-2xl border border-white/10 px-2 text-[11px] font-bold tracking-[0.08em] sm:text-sm" onClick={() => setWithdrawOpen(true)}>WITHDRAW</button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <AccountTile icon={<span className="text-lg font-bold text-mint">+</span>} label="Available" value={`${qpts(profile.balances.main)} QUANT`} onClick={() => setView("history")} />
            <AccountTile icon={<span className="text-lg font-bold text-gold">◌</span>} label="Frozen" value={`${qpts(profile.balances.frozen)} QUANT`} onClick={() => setView("history")} />
            {cfg.features.friends ? <AccountTile icon={<IconFriends size={19} className="text-violet" />} label="Referral rewards" value={referralSummary ? `${qpts(referralSummary.pointsEarned)} QUANT` : "View friends"} detail={`${referralSummary?.directCount ?? profile.referralCount} invited`} onClick={() => go("friends")} /> : null}
            {cfg.features.farm ? <AccountTile icon={<IconFarm size={19} className="text-mint" />} label="Farm" value="Claim rewards" onClick={() => go("farm")} /> : null}
            {cfg.features.tasks ? <AccountTile icon={<IconTasks size={19} className="text-violet" />} label="Tasks" value="Earn rewards" onClick={() => go("tasks")} /> : null}
            <AccountTile icon={<IconInfo size={19} className="text-muted" />} label="Balance history" value="View ledger" onClick={() => setView("history")} />
            <AccountTile icon={<IconBot size={19} className="text-mint" />} label="Help & support" value="Message our team" onClick={() => setView("support")} />
            <AccountTile icon={<IconInfo size={19} className="text-muted" />} label="FAQ & legal" value="How rewards work" onClick={() => setView("legal")} />
          </div>

          {cfg.features.friends ? <div className="card flex items-center justify-between gap-3 p-4">
            <div className="min-w-0 flex-1">
              <p className="text-[11px] uppercase tracking-wider text-muted">Your referral link</p>
              <p className="mt-1 truncate text-sm">{profile.referralLink}</p>
            </div>
            <CopyButton text={profile.referralLink} label="Copy link" />
          </div> : null}

          <div className="px-1 text-xs text-muted">Member since {fmtDate(profile.createdAt, false)}</div>

          <Disclaimer />

          <Sheet open={depositOpen} onClose={() => setDepositOpen(false)} title="Deposit">
            <div className="space-y-4">
              <div className="rounded-2xl border border-gold/20 bg-gold/[0.07] p-3 text-xs leading-relaxed text-gold">
                <IconInfo size={15} className="mr-1 inline align-[-3px]" /> Only send USDT using the BEP20 network.
              </div>
              {depositAddressLoading ? <div className="flex justify-center py-8"><Spinner size={28} /></div> : depositAddress ? (
                <>
                  {depositQr ? <div className="mx-auto w-fit rounded-2xl bg-white p-3"><img src={depositQr} alt="Deposit QR code" className="h-48 w-48" /></div> : null}
                  <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-3">
                    <p className="break-all font-mono text-xs leading-relaxed text-white/85">{depositAddress}</p>
                    <CopyButton text={depositAddress} label="Copy address" className="btn-primary btn-sm mt-3 w-full" />
                  </div>
                </>
              ) : <p className="py-8 text-center text-sm text-gold">Deposit is temporarily unavailable. Please try again shortly.</p>}
            </div>
          </Sheet>

          <Sheet open={withdrawOpen} onClose={() => setWithdrawOpen(false)} title="Withdraw">
            <form className="space-y-3" onSubmit={submitWithdrawal}>
              <label className="block text-xs font-medium text-muted">Amount (USDT)<input className="input mt-1" inputMode="decimal" value={withdrawalAmount} onChange={(e) => setWithdrawalAmount(e.target.value)} placeholder="0.00" /></label>
              <label className="block text-xs font-medium text-muted">Destination address<input className="input mt-1" value={withdrawalDestination} onChange={(e) => setWithdrawalDestination(e.target.value)} placeholder="0x…" autoComplete="off" /></label>
              <p className="text-[11px] text-muted">Available: {withdrawalBalance?.availableWithdrawableBalance ?? "—"} USDT</p>{withdrawalPolicy ? <p className="text-[11px] text-muted">Limits: {withdrawalPolicy.minimumUsdt}–{withdrawalPolicy.maximumUsdt} USDT · Fee: {withdrawalPolicy.feeMode === "percentage" ? `${withdrawalPolicy.feePercentage}%` : `${withdrawalPolicy.feeAmountUsdt} USDT`} · Remaining today: {withdrawalPolicy.remainingDailyAmount ?? "unlimited"}{withdrawalPolicy.remainingDailyCount === null ? "" : ` (${withdrawalPolicy.remainingDailyCount} requests)`}</p> : null}
              <button className="btn-primary w-full" type="submit" disabled={withdrawalSubmitting || !withdrawalAmount.trim() || !withdrawalDestination.trim()}>{withdrawalSubmitting ? "Submitting…" : "Submit request"}</button>
            </form>
            <div className="mt-5 border-t border-white/[0.06] pt-4">
              <div className="flex items-center justify-between"><p className="text-sm font-semibold">Recent requests</p><button type="button" className="text-xs text-mint" onClick={() => void loadWithdrawals()} disabled={withdrawalLoading}>{withdrawalLoading ? "Refreshing…" : "Refresh"}</button></div>
              {withdrawalLoading && withdrawals.length === 0 ? <p className="mt-3 text-xs text-muted">Loading…</p> : withdrawals.length === 0 ? <p className="mt-3 text-xs text-muted">No requests yet.</p> : <ul className="mt-3 space-y-2">{withdrawals.map((w) => <li key={w.id} className="rounded-xl bg-white/[0.04] p-3"><div className="flex items-center justify-between gap-3"><span className="text-sm font-medium">{w.amount} USDT</span><StatusBadge status={w.status} /></div><p className="mt-1 truncate font-mono text-[10px] text-muted">{w.destination}</p>{w.txHash ? <p className="mt-1 truncate text-[10px] text-muted">Transaction ID: {w.txHash}</p> : null}</li>)}</ul>}
            </div>
          </Sheet>
        </div>
      ) : null}

      {view === "history" ? (
        <div>
          <SectionTitle eyebrow="Ledger" title="Every balance movement" />
          {loadingHistory && history.length === 0 ? <Skeleton className="h-32 w-full" /> : null}
          {!loadingHistory && history.length === 0 ? <p className="rounded-md border border-dashed border-white/10 p-5 text-center text-sm text-muted">No movements yet.</p> : null}
          <ul className="divide-y divide-white/[0.05] overflow-hidden rounded-md border border-white/[0.06]">
            {history.map((h) => {
              const n = Number(h.delta);
              return (
                <li key={h.id} className="flex min-w-0 items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{KIND_LABEL[h.kind] ?? h.kind.replace(/_/g, " ").toLowerCase()}</p>
                    <p className="text-[11px] text-muted">
                      {timeAgo(h.createdAt)} · {fmtDate(h.createdAt)}
                    </p>
                  </div>
                  <div className="min-w-0 max-w-[45%] break-all text-right">
                    <p className={`text-sm font-semibold tabular-nums ${n >= 0 ? "text-mint" : "text-muted"}`}>
                      {n >= 0 ? "+" : ""}
                      {qpts(h.delta)}
                    </p>
                    <p className="text-[10px] text-muted tabular-nums">bal {qpts(h.balanceAfter)}</p>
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
              <div className="mb-3 flex min-w-0 items-center justify-between gap-2">
            <p className="text-xs text-muted">Messages are answered by our staff, usually within a day.</p>
            {ticket ? <StatusBadge status={ticket.status} /> : null}
          </div>
          <div className="min-h-[220px] space-y-2.5 overflow-y-auto rounded-md border border-white/[0.06] bg-ink/40 p-3" aria-live="polite">
            {ticket === undefined ? <Skeleton className="h-16 w-3/4" /> : null}
            {ticket === null ? (
              <div className="flex flex-col items-center gap-2 py-10 text-center">
                <IconBot size={30} className="text-mint" />
                <p className="text-sm font-medium">Hi {profile.displayName.split(" ")[0]}!</p>
                <p className="max-w-xs text-xs text-muted">Ask us anything about your rewards, tasks or account. We never ask for passwords or payment details.</p>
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
          <form onSubmit={sendMessage} className="mt-3 flex min-w-0 items-end gap-2">
            <textarea className="input min-w-0 max-h-32 min-h-[46px] flex-1 resize-none py-3" rows={1} maxLength={2000} placeholder="Type your message…" value={msg} onChange={(e) => setMsg(e.target.value)} aria-label="Message" />
            <button className="btn-primary px-4" type="submit" disabled={!msg.trim() || sending} aria-label="Send">
              {sending ? <Spinner size={16} /> : <IconSend size={18} />}
            </button>
          </form>
          <p className="mt-2 flex items-center gap-1.5 text-[11px] text-muted">
            <IconExternal size={12} /> You'll also get our replies in the Telegram chat.
          </p>
        </div>
      ) : null}

      {view === "legal" ? (
        <div className="space-y-4">
          <section className="card p-4">
            <p className="eyebrow">QUANTORA FAQ</p>
            <h2 className="mt-1 text-xl font-bold">How rewards work</h2>
            <p className="mt-2 text-sm leading-relaxed text-muted">QUANT is your in-app reward balance for Farm claims, verified tasks, gifts and referrals.</p>
          </section>
          {[
            ["How do I earn?", "Use Farm, complete verified tasks, claim gifts and invite friends. Each activity has its own eligibility and verification rules."],
            ["What are the account rules?", "One person, one account. Multi-accounting, bots, referral abuse and forged proof are prohibited and may lead to restriction."],
            ["How is my information used?", "QUANTORA receives the Telegram profile data needed to operate the Mini App and stores reward activity, submissions, support messages and security logs."],
            ["Need help?", "Use Help & support in this Account section. Staff replies appear here and in the Telegram chat."],
          ].map(([heading, copy]) => (
            <section key={heading} className="card p-4">
              <h2 className="font-display text-base font-semibold">{heading}</h2>
              <p className="mt-2 text-sm leading-relaxed text-muted">{copy}</p>
            </section>
          ))}
          <p className="text-xs leading-relaxed text-muted">These rules and the reward structure may change. The current version shown inside QUANTORA applies to your account.</p>
        </div>
      ) : null}
    </section>
  );
}

function AccountTile({ icon, label, value, detail, onClick }: { icon: ReactNode; label: string; value: string; detail?: string; onClick: () => void }) {
  return (
    <button className="card flex min-h-[112px] flex-col items-start justify-between p-3.5 text-left transition hover:border-white/15 hover:bg-white/[0.045]" onClick={onClick}>
      <div className="flex w-full items-center justify-between">
        <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/[0.06]">{icon}</span>
        <IconExternal size={14} className="text-muted/70" />
      </div>
      <div className="mt-3 w-full">
        <p className="text-xs font-medium text-muted">{label}</p>
        <p className="mt-0.5 truncate text-sm font-semibold">{value}</p>
        {detail ? <p className="mt-0.5 text-[10px] text-muted">{detail}</p> : null}
      </div>
    </button>
  );
}
