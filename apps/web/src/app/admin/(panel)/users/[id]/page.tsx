"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { api, fmtDate, qpts, timeAgo } from "@/lib/client";
import { errMsg, useApi } from "@/components/admin/hooks";
import { usePerm } from "@/components/admin/perm";
import { Alert, Empty, Field, Kpi, Loading, Modal, PageHeader, Panel, Tag } from "@/components/admin/ui";

interface Detail {
  id: string;
  telegramId: string;
  username: string | null;
  firstName: string | null;
  lastName: string | null;
  displayName: string;
  languageCode: string;
  status: string;
  statusReason: string | null;
  referralCode: string;
  referrer: { id: string; username: string | null; firstName: string | null } | null;
  directReferralCount: number;
  qualifiedAt: string | null;
  welcomeGiftAt: string | null;
  lastSeenAt: string | null;
  createdAt: string;
  accounts: { kind: string; balance: string }[];
  farm: { rateMilliPerHour: string; paused: boolean; pausedReason: string | null; totalClaimed: string; claimCount: number; lastClaimAt: string | null } | null;
  history: { id: string; kind: string; delta: string; balanceAfter: string; memo: string | null; createdAt: string }[];
  submissions: { id: string; status: string; createdAt: string; task: { title: string; reward: string } }[];
        refsOut: { id: string; level: number; points: string; createdAt: string; referred: { id: string; username: string | null; firstName: string | null; qualifiedAt: string | null } }[];
  refsIn: { referrer: { id: string; username: string | null; firstName: string | null } } | null;
  tickets: { id: string; subject: string; status: string; lastMessageAt: string }[];
  gifts: { id: string; reward: string; createdAt: string; campaign: { title: string; kind: string } }[];
  tree: { level: number; members: { id: string; name: string; username: string | null; joinedAt: string; qualified: boolean; points: string }[] }[];
  stats: { referrals: number; qualifiedReferrals: number };
}

const KINDS: Record<string, string> = {
  WELCOME_GIFT: "Welcome gift",
  DAILY_GIFT: "Daily gift",
  PROMO_GIFT: "Promo code",
  CAMPAIGN_GIFT: "Campaign gift",
  FARM_CLAIM: "Farm claim",
  TASK_REWARD: "Task reward",
  REFERRAL_REWARD: "Referral reward",
  ADMIN_CREDIT: "Admin credit",
  ADMIN_DEBIT: "Admin debit",
  ADMIN_FREEZE: "Freeze",
  ADMIN_UNFREEZE: "Unfreeze",
};

function safeBigInt(value: unknown): bigint {
  try {
    if (typeof value === "bigint") return value;
    if (typeof value === "number" && Number.isInteger(value)) return BigInt(value);
    if (typeof value === "string" && /^-?\d+$/.test(value)) return BigInt(value);
  } catch {
    // Keep a damaged legacy ledger row visible instead of crashing the page.
  }
  return 0n;
}

export default function UserDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { data, error, loading, reload } = useApi<Detail>(`/api/admin/users/${id}`);
  const canManage = usePerm("users.manage");
  const canPoints = usePerm("users.manage");
  const [tab, setTab] = useState<"history" | "tasks" | "referrals" | "tickets" | "gifts">("history");
  const [modal, setModal] = useState<null | "points" | "status" | "farm">(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ k: "ok" | "error"; t: string } | null>(null);
  const [pf, setPf] = useState({ action: "credit", amount: "", reason: "" });
  const [confirmPoints, setConfirmPoints] = useState(false);
  const [sf, setSf] = useState({ status: "ACTIVE", reason: "" });
  const [ff, setFf] = useState({ rate: "", paused: false, reason: "" });

  if (error) return <Alert kind="error">{error}</Alert>;
  if (loading && !data) return <Loading rows={6} />;
  if (!data) return null;
  // Older records and partially migrated accounts may not contain every
  // optional collection. Normalize them before rendering so one bad row does
  // not take down the complete admin detail route.
  const u = {
    ...data,
    accounts: Array.isArray(data.accounts) ? data.accounts : [],
    history: Array.isArray(data.history) ? data.history : [],
    submissions: Array.isArray(data.submissions) ? data.submissions : [],
    refsOut: Array.isArray(data.refsOut) ? data.refsOut : [],
    tickets: Array.isArray(data.tickets) ? data.tickets : [],
    gifts: Array.isArray(data.gifts) ? data.gifts : [],
    tree: Array.isArray(data.tree) ? data.tree : [],
  };
  const main = u.accounts.find((a) => a.kind === "MAIN");
  const frozen = u.accounts.find((a) => a.kind === "FROZEN");
  const rate = u.farm ? Number(u.farm.rateMilliPerHour) / 1000 : null;

  const run = async (fn: () => Promise<unknown>, okText: string) => {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
      setMsg({ k: "ok", t: okText });
      setModal(null);
      await reload();
      return true;
    } catch (e) {
      setMsg({ k: "error", t: errMsg(e) });
      return false;
    } finally {
      setBusy(false);
    }
  };

  const doPoints = () =>
    run(async () => {
      await api(`/api/admin/users/${id}/points`, { method: "POST", body: pf });
      setPf({ action: pf.action, amount: "", reason: "" });
    }, `Points ${pf.action} recorded.`);

  const doStatus = () =>
    run(async () => {
      await api(`/api/admin/users/${id}/status`, { method: "POST", body: sf });
      setSf({ status: sf.status, reason: "" });
    }, "User status updated.");

  const doFarm = () =>
    run(
      async () => {
        const body: Record<string, unknown> = {};
        if (ff.rate.trim() !== "") body.rate = Number(ff.rate);
        if (ff.paused !== (u.farm?.paused ?? false)) {
          body.paused = ff.paused;
          body.reason = ff.reason;
        }
        if (Object.keys(body).length === 0) throw new Error("Nothing changed.");
        await api(`/api/admin/users/${id}/farm`, { method: "POST", body });
      },
      "Farm settings updated."
    );

  return (
    <>
      <p className="mb-3 text-xs text-muted">
        <Link href="/admin/users" className="hover:text-mint">
          ← Users
        </Link>
      </p>
      <PageHeader
        eyebrow="Member"
        title={u.displayName}
        sub={`${u.username ? `@${u.username} · ` : ""}Telegram ID ${u.telegramId} · referral code ${u.referralCode}`}
        actions={
          <>
            {canManage ? (
              <>
                <button className="admin-btn" onClick={() => { setSf({ status: u.status === "ACTIVE" ? "RESTRICTED" : "ACTIVE", reason: "" }); setModal("status"); }}>
                  {u.status === "ACTIVE" ? "Restrict / suspend" : "Change status"}
                </button>
                <button className="admin-btn" onClick={() => { setFf({ rate: rate !== null ? String(rate) : "", paused: u.farm?.paused ?? false, reason: "" }); setModal("farm"); }}>
                  Farm settings
                </button>
              </>
            ) : null}
            {canPoints ? (
              <button className="admin-btn-primary" onClick={() => { setPf({ action: "credit", amount: "", reason: "" }); setModal("points"); }}>
                Adjust points
              </button>
            ) : null}
          </>
        }
      />

      {msg ? <div className="mb-4"><Alert kind={msg.k}>{msg.t}</Alert></div> : null}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Kpi label="Main balance" value={qpts(main?.balance)} tone="mint" />
        <Kpi label="Frozen" value={qpts(frozen?.balance)} hint="Held for review; not spendable" tone="gold" />
        <Kpi label="Status" value={<Tag value={u.status} />} hint={u.statusReason ?? undefined} />
        <Kpi label="Qualified" value={u.qualifiedAt ? "Yes" : "No"} hint={u.qualifiedAt ? fmtDate(u.qualifiedAt, false) : "First farm claim or approved task"} />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Panel title="Profile" className="lg:col-span-1">
          <dl className="space-y-2 text-sm">
            {[
              ["Joined", fmtDate(u.createdAt)],
              ["Last seen", timeAgo(u.lastSeenAt)],
              ["Language", u.languageCode],
              ["Referred by", u.refsIn?.referrer ? <Link href={`/admin/users/${u.refsIn.referrer.id}`} className="text-mint hover:underline">{u.refsIn.referrer.firstName ?? u.refsIn.referrer.username ?? "Member"}</Link> : "—"],
              ["Direct referrals", `${u.stats.referrals} (${u.stats.qualifiedReferrals} qualified)`],
            ].map(([k, v]) => (
              <div key={String(k)} className="flex items-center justify-between gap-3">
                <dt className="text-muted">{k}</dt>
                <dd className="text-right">{v}</dd>
              </div>
            ))}
          </dl>
        </Panel>
        <Panel title="Farm" className="lg:col-span-1">
          {u.farm ? (
            <dl className="space-y-2 text-sm">
              <div className="flex items-center justify-between"><dt className="text-muted">Status</dt><dd>{u.farm.paused ? <Tag value="PAUSED" /> : "Active"}</dd></div>
              <div className="flex items-center justify-between"><dt className="text-muted">Rate</dt><dd>{rate !== null ? `${rate} pts/hour` : "—"}</dd></div>
              <div className="flex items-center justify-between"><dt className="text-muted">Total claimed</dt><dd className="tabular-nums">{qpts(u.farm.totalClaimed)} pts</dd></div>
              <div className="flex items-center justify-between"><dt className="text-muted">Claims</dt><dd>{u.farm.claimCount}</dd></div>
              <div className="flex items-center justify-between"><dt className="text-muted">Last claim</dt><dd>{timeAgo(u.farm.lastClaimAt)}</dd></div>
              {u.farm.pausedReason ? <p className="text-xs text-gold">Paused: {u.farm.pausedReason}</p> : null}
            </dl>
          ) : (
            <Empty>No farm state yet.</Empty>
          )}
        </Panel>
        <Panel title="Gifts & welcome" className="lg:col-span-1">
          <p className="text-sm text-muted">Welcome gift: {u.welcomeGiftAt ? fmtDate(u.welcomeGiftAt) : "not yet"}</p>
          <p className="mt-1 text-sm text-muted">Gift claims: {u.gifts.length}</p>
          <p className="mt-3 text-xs text-muted">Admins can credit, debit or freeze points with a written reason. Every change is written to the append-only ledger and the audit log.</p>
        </Panel>
      </div>

      <div className="mt-6">
        <div className="mb-3 flex gap-2 overflow-x-auto">
          {(["history", "tasks", "referrals", "tickets", "gifts"] as const).map((t) => (
            <button key={t} className={`whitespace-nowrap rounded-full px-3.5 py-1.5 text-sm font-medium ${tab === t ? "bg-mint text-ink" : "bg-white/5 text-muted hover:text-text"}`} onClick={() => setTab(t)}>
              {{ history: "Ledger history", tasks: "Submissions", referrals: "Referrals", tickets: "Tickets", gifts: "Gifts" }[t]}
            </button>
          ))}
        </div>
        {tab === "history" ? (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Date</th><th>Type</th><th className="text-right">Change</th><th className="text-right">Balance after</th><th>Note</th></tr></thead>
              <tbody>
                {u.history.map((h) => (
                  <tr key={h.id}>
                    <td className="whitespace-nowrap text-xs text-muted">{fmtDate(h.createdAt)}</td>
                    <td>{KINDS[h.kind] ?? h.kind}</td>
                    <td className={`text-right font-semibold tabular-nums ${safeBigInt(h.delta) < 0n ? "text-danger" : "text-mint"}`}>{safeBigInt(h.delta) > 0n ? "+" : ""}{qpts(h.delta)}</td>
                    <td className="text-right tabular-nums">{qpts(h.balanceAfter)}</td>
                    <td className="max-w-[260px] truncate text-xs text-muted">{h.memo ?? ""}</td>
                  </tr>
                ))}
                {u.history.length === 0 ? <tr><td colSpan={5}><Empty>No ledger entries.</Empty></td></tr> : null}
              </tbody>
            </table>
          </div>
        ) : null}
        {tab === "tasks" ? (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Task</th><th>Status</th><th className="text-right">Reward</th><th>Submitted</th></tr></thead>
              <tbody>
                {u.submissions.map((s) => (
                  <tr key={s.id}>
                    <td>{s.task?.title ?? "Deleted task"}</td>
                    <td><Tag value={s.status} /></td>
                    <td className="text-right tabular-nums">{qpts(s.task?.reward)}</td>
                    <td className="text-xs text-muted">{timeAgo(s.createdAt)}</td>
                  </tr>
                ))}
                {u.submissions.length === 0 ? <tr><td colSpan={4}><Empty>No submissions.</Empty></td></tr> : null}
              </tbody>
            </table>
          </div>
        ) : null}
        {tab === "referrals" ? (
          <Panel>
            {u.tree.length === 0 ? (
              <Empty>No referrals yet.</Empty>
            ) : (
              u.tree.map((g) => (
                <div key={g.level} className="mb-5">
                  <p className="eyebrow mb-2">Level {g.level} · {g.members.length} members</p>
                  <ul className="grid gap-2 sm:grid-cols-2">
                    {g.members.map((m) => (
                      <li key={m.id} className="flex items-center justify-between rounded-md border border-white/[0.06] p-2.5 text-sm">
                        <Link href={`/admin/users/${m.id}`} className="truncate hover:text-mint">{m.name} {m.username ? <span className="text-xs text-muted">@{m.username}</span> : null}</Link>
                        <span className="shrink-0 text-xs text-muted">{m.qualified ? <span className="text-mint">qualified</span> : "pending"} · {qpts(m.points)} pts</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))
            )}
          </Panel>
        ) : null}
        {tab === "tickets" ? (
          <Panel>
            {u.tickets.length === 0 ? (
              <Empty>No support tickets.</Empty>
            ) : (
              <ul className="divide-y divide-white/[0.06]">
                {u.tickets.map((t) => (
                  <li key={t.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                    <Link href={`/admin/support?id=${t.id}`} className="truncate hover:text-mint">{t.subject}</Link>
                    <span className="shrink-0 text-xs text-muted"><Tag value={t.status} /> {timeAgo(t.lastMessageAt)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        ) : null}
        {tab === "gifts" ? (
          <Panel>
            {u.gifts.length === 0 ? (
              <Empty>No gifts claimed.</Empty>
            ) : (
              <ul className="divide-y divide-white/[0.06]">
                {u.gifts.map((g) => (
                  <li key={g.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                    <span>{g.campaign.title}</span>
                    <span className="text-xs text-muted">+{qpts(g.reward)} pts · {timeAgo(g.createdAt)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        ) : null}
      </div>

      <Modal open={modal === "points"} title="Adjust points" onClose={() => setModal(null)}
        footer={<>
          <button className="admin-btn" onClick={() => setModal(null)}>Cancel</button>
          <button className="admin-btn-primary" disabled={busy || !/^\d{1,12}$/.test(pf.amount) || pf.reason.trim().length < 3 || (["debit", "freeze"].includes(pf.action) && !confirmPoints)} onClick={() => (["debit", "freeze"].includes(pf.action) && !confirmPoints ? setConfirmPoints(true) : doPoints())}>
            {busy ? "Working…" : confirmPoints ? "Confirm and apply" : "Apply"}
          </button>
        </>}>
        <div className="space-y-3">
          <Field label="Action">
            <select className="admin-input" value={pf.action} onChange={(e) => { setPf({ ...pf, action: e.target.value }); setConfirmPoints(false); }}>
              <option value="credit">Credit points (add to main balance)</option>
              <option value="debit">Debit points (remove from main balance)</option>
              <option value="freeze">Freeze (move main → frozen)</option>
              <option value="unfreeze">Unfreeze (move frozen → main)</option>
            </select>
          </Field>
          <Field label="Amount (whole points)">
            <input className="admin-input" inputMode="numeric" value={pf.amount} onChange={(e) => { setPf({ ...pf, amount: e.target.value.replace(/\D/g, "").slice(0, 12) }); setConfirmPoints(false); }} />
          </Field>
          <Field label="Reason (written to audit log)" hint="Members see this note in their ledger.">
            <textarea className="admin-input" rows={2} value={pf.reason} onChange={(e) => { setPf({ ...pf, reason: e.target.value }); setConfirmPoints(false); }} />
          </Field>
          {["debit", "freeze"].includes(pf.action) ? <Alert kind="warn">This removes {qpts(pf.amount || "0")} points from the member's spendable balance. {confirmPoints ? "Press Confirm and apply to proceed." : ""}</Alert> : null}
        </div>
      </Modal>

      <Modal open={modal === "status"} title="Change member status" onClose={() => setModal(null)}
        footer={<><button className="admin-btn" onClick={() => setModal(null)}>Cancel</button><button className="admin-btn-primary" disabled={busy || sf.reason.trim().length < 3 || sf.status === u.status} onClick={doStatus}>{busy ? "Working…" : "Apply"}</button></>}>
        <div className="space-y-3">
          <Field label="New status">
            <select className="admin-input" value={sf.status} onChange={(e) => setSf({ ...sf, status: e.target.value })}>
              <option value="ACTIVE">Active</option>
              <option value="RESTRICTED">Restricted — can use the app but cannot claim/referral-earn</option>
              <option value="SUSPENDED">Suspended — blocked from the app</option>
            </select>
          </Field>
          <Field label="Reason (sent to the member)"><textarea className="admin-input" rows={2} value={sf.reason} onChange={(e) => setSf({ ...sf, reason: e.target.value })} /></Field>
        </div>
      </Modal>

      <Modal open={modal === "farm"} title="Farm settings" onClose={() => setModal(null)}
        footer={<><button className="admin-btn" onClick={() => setModal(null)}>Cancel</button><button className="admin-btn-primary" disabled={busy} onClick={doFarm}>{busy ? "Working…" : "Save"}</button></>}>
        <div className="space-y-3">
          <Field label="Rate override (points per hour, 0–1000)" hint="Leave blank to keep the current rate. Applies only to this member.">
            <input className="admin-input" inputMode="decimal" value={ff.rate} onChange={(e) => setFf({ ...ff, rate: e.target.value.replace(/[^\d.]/g, "") })} />
          </Field>
          <Field label="Pause farming">
            <select className="admin-input" value={ff.paused ? "1" : "0"} onChange={(e) => setFf({ ...ff, paused: e.target.value === "1" })}>
              <option value="0">Farming active</option>
              <option value="1">Farming paused</option>
            </select>
          </Field>
          {ff.paused ? <Field label="Reason for pause"><textarea className="admin-input" rows={2} value={ff.reason} onChange={(e) => setFf({ ...ff, reason: e.target.value })} /></Field> : null}
        </div>
      </Modal>
    </>
  );
}
