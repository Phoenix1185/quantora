"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/client";
import { errMsg, useApi } from "@/components/admin/hooks";
import { Alert, Field, Loading, PageHeader, Panel, Toggle } from "@/components/admin/ui";

interface Cfg {
  welcomePoints: number;
  farm: { enabled: boolean; ratePointsPerHour: number; maxAccrualHours: number; minClaimIntervalMinutes: number; minClaimPoints: number; dailyCapPoints: number; requiresCompulsoryTasks: boolean; usdtDailyProfitRate: string };
  referrals: { enabled: boolean; levels: number[]; dailyCapPoints: number };
  gifts: { enabled: boolean; dailyGiftPoints: number; dailyGiftRequiresCompulsoryTasks: boolean; promoEnabled: boolean };
  tasks: { enabled: boolean; submissionsPerDayPerUser: number };
  trading: { enabled: boolean; previewPaused: boolean; pairs: string[] };
  features: { farm: boolean; tasks: boolean; friends: boolean; gifts: boolean; trade: boolean };
  maintenance: { enabled: boolean; message: string };
  usdt: { deposits: { enabled: boolean; minimumUsdt: string; maximumUsdt: string; requiredConfirmations: number; processingPolicy: "immediate" | "manual_review"; combineDeposits: boolean }; withdrawals: { enabled: boolean; minimumUsdt: string; maximumUsdt: string; maxPerUserPerUtcDay: number; maxDailyAmountUsdt: string; feeMode: "fixed" | "percentage"; feeAmountUsdt: string; feePercentage: string; cooldownMinutes: number } };
}

function NumField({ label, hint, value, min, max, onChange }: { label: string; hint?: string; value: number; min: number; max: number; onChange: (v: number) => void }) {
  return (
    <Field label={label} hint={hint}>
      <input className="admin-input" inputMode="decimal" step="0.001" value={String(value)} onChange={(e) => { const n = Number(e.target.value); if (Number.isFinite(n)) onChange(Math.max(min, Math.min(max, n))); }} />
    </Field>
  );
}

function PercentField({ label, hint, value, min, max, onChange }: { label: string; hint?: string; value: string; min: number; max: number; onChange: (v: string) => void }) {
  const percent = Number(value) * 100;
  return (
    <Field label={label} hint={hint}>
      <input className="admin-input" inputMode="decimal" step="0.001" value={Number.isFinite(percent) ? String(percent) : ""} onChange={(e) => { const n = Number(e.target.value); if (Number.isFinite(n)) onChange(String(Math.max(min, Math.min(max, n)) / 100)); }} />
    </Field>
  );
}

export default function SettingsPage() {
  const { data, error, loading } = useApi<Cfg>("/api/admin/settings");
  const [c, setC] = useState<Cfg | null>(null);
  const [pairs, setPairs] = useState("");
  const [msg, setMsg] = useState<{ k: "ok" | "error"; t: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (data) {
      setC(data);
      setPairs(data.trading.pairs.join(", "));
    }
  }, [data]);

  if (error) return <Alert kind="error">{error}</Alert>;
  if (loading && !c) return <Loading rows={8} />;
  if (!c) return null;

  const up = (fn: (x: Cfg) => void) => setC((s) => { if (!s) return s; const n = structuredClone(s); fn(n); return n; });

  const save = async () => {
    setBusy(true);
    setMsg(null);
    const cfg = structuredClone(c);
    cfg.trading.pairs = pairs.split(/[,\s]+/).map((s) => s.trim().toUpperCase()).filter(Boolean).slice(0, 10);
    try {
      await api("/api/admin/settings", { method: "PUT", body: cfg });
      setMsg({ k: "ok", t: "Settings saved. Changes apply within a few seconds." });
    } catch (e) {
      setMsg({ k: "error", t: errMsg(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader eyebrow="Governance" title="Settings & features" sub="Global economics and feature switches. Every change is audited." actions={<button className="admin-btn-primary" disabled={busy} onClick={save}>{busy ? "Saving…" : "Save settings"}</button>} />
      {msg ? <div className="mb-4"><Alert kind={msg.k}>{msg.t}</Alert></div> : null}
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Features" sub="Switch off parts of the app for everyone">
          <div className="space-y-2">
            {(["farm", "tasks", "friends", "gifts", "trade"] as const).map((k) => (
              <Toggle key={k} label={{ farm: "Farm (passive QUANT)", tasks: "Tasks", friends: "Friends & referrals", gifts: "Gifts", trade: "Preview trading view" }[k]} checked={c.features[k]} onChange={(b) => up((x) => { x.features[k] = b; })} />
            ))}
          </div>
        </Panel>
        <Panel title="Maintenance">
          <div className="space-y-3">
            <Toggle label="Maintenance mode" hint="Shows a notice to members; staff can still sign in" checked={c.maintenance.enabled} onChange={(b) => up((x) => { x.maintenance.enabled = b; })} />
            <Field label="Notice"><textarea className="admin-input" rows={2} maxLength={500} value={c.maintenance.message} onChange={(e) => up((x) => { x.maintenance.message = e.target.value; })} /></Field>
          </div>
        </Panel>
        <Panel title="Welcome & tasks">
          <div className="grid gap-3 sm:grid-cols-2">
            <NumField label="Welcome QUANT" value={c.welcomePoints} min={0} max={10000} onChange={(v) => up((x) => { x.welcomePoints = v; })} />
            <NumField label="Task submissions per day / member" value={c.tasks.submissionsPerDayPerUser} min={1} max={500} onChange={(v) => up((x) => { x.tasks.submissionsPerDayPerUser = v; })} />
          </div>
        </Panel>
        <Panel title="Farm">
          <div className="space-y-3">
            <Toggle label="Farm enabled" checked={c.farm.enabled} onChange={(b) => up((x) => { x.farm.enabled = b; })} />
            <Toggle label="Requires compulsory tasks" hint="Members must finish compulsory tasks before claiming" checked={c.farm.requiresCompulsoryTasks} onChange={(b) => up((x) => { x.farm.requiresCompulsoryTasks = b; })} />
            <div className="grid gap-3 sm:grid-cols-2">
              <NumField label="QUANT rate per hour" value={c.farm.ratePointsPerHour} min={0} max={1000} onChange={(v) => up((x) => { x.farm.ratePointsPerHour = v; })} />
              <NumField label="Max accrual (hours)" value={c.farm.maxAccrualHours} min={1} max={168} onChange={(v) => up((x) => { x.farm.maxAccrualHours = v; })} />
              <NumField label="Min claim interval (minutes)" value={c.farm.minClaimIntervalMinutes} min={0} max={1440} onChange={(v) => up((x) => { x.farm.minClaimIntervalMinutes = v; })} />
              <NumField label="Minimum claim QUANT" value={c.farm.minClaimPoints} min={0} max={10000} onChange={(v) => up((x) => { x.farm.minClaimPoints = v; })} />
              <NumField label="Daily cap (QUANT)" value={c.farm.dailyCapPoints} min={0} max={1000000} onChange={(v) => up((x) => { x.farm.dailyCapPoints = v; })} />
              <PercentField label="USDT profit rate (% per day)" hint="Enter 0.02 for 0.02% per day. The stored value is 0.0002." value={c.farm.usdtDailyProfitRate} min={0} max={100} onChange={(v) => up((x) => { x.farm.usdtDailyProfitRate = v; })} />
            </div>
          </div>
        </Panel>
        <Panel title="Referrals">
          <div className="space-y-3">
            <Toggle label="Referrals enabled" checked={c.referrals.enabled} onChange={(b) => up((x) => { x.referrals.enabled = b; })} />
            <NumField label="Direct invite bonus (QUANT)" hint="Awarded once when a directly invited member first qualifies." value={c.referrals.levels[0] ?? 25} min={0} max={10000} onChange={(v) => up((x) => { x.referrals.levels = [v]; })} />
            <NumField label="Daily referral cap (QUANT)" value={c.referrals.dailyCapPoints} min={0} max={100000} onChange={(v) => up((x) => { x.referrals.dailyCapPoints = v; })} />
          </div>
        </Panel>
        <Panel title="Gifts">
          <div className="space-y-3">
            <Toggle label="Gifts enabled" checked={c.gifts.enabled} onChange={(b) => up((x) => { x.gifts.enabled = b; })} />
            <Toggle label="Promo codes enabled" checked={c.gifts.promoEnabled} onChange={(b) => up((x) => { x.gifts.promoEnabled = b; })} />
            <Toggle label="Daily gift requires compulsory tasks" checked={c.gifts.dailyGiftRequiresCompulsoryTasks} onChange={(b) => up((x) => { x.gifts.dailyGiftRequiresCompulsoryTasks = b; })} />
            <NumField label="Daily gift QUANT" value={c.gifts.dailyGiftPoints} min={0} max={10000} onChange={(v) => up((x) => { x.gifts.dailyGiftPoints = v; })} />
          </div>
        </Panel>
        <Panel title="USDT financial controls" sub="Applied immediately, audited with old/new values. Zero limits mean unlimited and preserve existing behavior.">
          <div className="space-y-3">
            <p className="text-xs font-semibold text-muted">Deposits</p>
            <Toggle label="Deposits enabled" checked={c.usdt.deposits.enabled} onChange={(b) => up((x) => { x.usdt.deposits.enabled = b; })} />
            <div className="grid gap-3 sm:grid-cols-2"><Field label="Minimum USDT"><input className="admin-input" value={c.usdt.deposits.minimumUsdt} onChange={(e) => up((x) => { x.usdt.deposits.minimumUsdt = e.target.value; })} /></Field><Field label="Maximum USDT"><input className="admin-input" value={c.usdt.deposits.maximumUsdt} onChange={(e) => up((x) => { x.usdt.deposits.maximumUsdt = e.target.value; })} /></Field></div>
            <div className="grid gap-3 sm:grid-cols-2"><NumField label="Required confirmations" value={c.usdt.deposits.requiredConfirmations} min={0} max={1000} onChange={(v) => up((x) => { x.usdt.deposits.requiredConfirmations = Math.round(v); })} /><Field label="Processing policy"><select className="admin-input" value={c.usdt.deposits.processingPolicy} onChange={(e) => up((x) => { x.usdt.deposits.processingPolicy = e.target.value as "immediate" | "manual_review"; })}><option value="immediate">Immediate</option><option value="manual_review">Manual review</option></select></Field></div>
            <Toggle label="Allow automatic combining" hint="Currently retained as an explicit policy flag; deposits are never combined implicitly." checked={c.usdt.deposits.combineDeposits} onChange={(b) => up((x) => { x.usdt.deposits.combineDeposits = b; })} />
            <p className="pt-2 text-xs font-semibold text-muted">Withdrawals</p>
            <Toggle label="Withdrawals enabled" checked={c.usdt.withdrawals.enabled} onChange={(b) => up((x) => { x.usdt.withdrawals.enabled = b; })} />
            <div className="grid gap-3 sm:grid-cols-2"><Field label="Minimum USDT"><input className="admin-input" value={c.usdt.withdrawals.minimumUsdt} onChange={(e) => up((x) => { x.usdt.withdrawals.minimumUsdt = e.target.value; })} /></Field><Field label="Maximum USDT"><input className="admin-input" value={c.usdt.withdrawals.maximumUsdt} onChange={(e) => up((x) => { x.usdt.withdrawals.maximumUsdt = e.target.value; })} /></Field><NumField label="Max requests / UTC day (0 = unlimited)" value={c.usdt.withdrawals.maxPerUserPerUtcDay} min={0} max={10000} onChange={(v) => up((x) => { x.usdt.withdrawals.maxPerUserPerUtcDay = Math.round(v); })} /><Field label="Max amount / UTC day (0 = unlimited)"><input className="admin-input" value={c.usdt.withdrawals.maxDailyAmountUsdt} onChange={(e) => up((x) => { x.usdt.withdrawals.maxDailyAmountUsdt = e.target.value; })} /></Field></div>
            <div className="grid gap-3 sm:grid-cols-2"><Field label="Fee mode"><select className="admin-input" value={c.usdt.withdrawals.feeMode} onChange={(e) => up((x) => { x.usdt.withdrawals.feeMode = e.target.value as "fixed" | "percentage"; })}><option value="fixed">Fixed USDT</option><option value="percentage">Percentage</option></select></Field><Field label={c.usdt.withdrawals.feeMode === "fixed" ? "Fixed fee (USDT)" : "Fee (%)"}><input className="admin-input" value={c.usdt.withdrawals.feeMode === "fixed" ? c.usdt.withdrawals.feeAmountUsdt : c.usdt.withdrawals.feePercentage} onChange={(e) => up((x) => { if (x.usdt.withdrawals.feeMode === "fixed") x.usdt.withdrawals.feeAmountUsdt = e.target.value; else x.usdt.withdrawals.feePercentage = e.target.value; })} /></Field><NumField label="Cooldown (minutes)" value={c.usdt.withdrawals.cooldownMinutes} min={0} max={10080} onChange={(v) => up((x) => { x.usdt.withdrawals.cooldownMinutes = Math.round(v); })} /></div>
          </div>
        </Panel>
        <Panel title="Preview trading">
          <div className="space-y-3">
            <Toggle label="Preview trading view enabled" checked={c.trading.enabled} onChange={(b) => up((x) => { x.trading.enabled = b; })} />
            <Toggle label="Preview paused" hint="Stops new preview trades" checked={c.trading.previewPaused} onChange={(b) => up((x) => { x.trading.previewPaused = b; })} />
            <Field label="Virtual index symbols (comma separated, e.g. QNT/PTS)"><input className="admin-input" value={pairs} onChange={(e) => setPairs(e.target.value)} /></Field>
            <Alert kind="info">The trading view requires a connected execution provider. QUANT rewards are separate from USDT deposits, withdrawals, and farm profit.</Alert>
          </div>
        </Panel>
      </div>
      <div className="mt-5 flex justify-end"><button className="admin-btn-primary" disabled={busy} onClick={save}>{busy ? "Saving…" : "Save settings"}</button></div>
    </>
  );
}
