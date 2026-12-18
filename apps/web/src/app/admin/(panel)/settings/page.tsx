"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/client";
import { errMsg, useApi } from "@/components/admin/hooks";
import { Alert, Field, Loading, PageHeader, Panel, Toggle } from "@/components/admin/ui";

interface Cfg {
  welcomePoints: number;
  farm: { enabled: boolean; ratePointsPerHour: number; maxAccrualHours: number; minClaimIntervalMinutes: number; minClaimPoints: number; dailyCapPoints: number; requiresCompulsoryTasks: boolean };
  referrals: { enabled: boolean; levels: number[]; dailyCapPoints: number };
  gifts: { enabled: boolean; dailyGiftPoints: number; dailyGiftRequiresCompulsoryTasks: boolean; promoEnabled: boolean };
  tasks: { enabled: boolean; submissionsPerDayPerUser: number };
  trading: { enabled: boolean; simulationPaused: boolean; pairs: string[] };
  features: { farm: boolean; tasks: boolean; friends: boolean; gifts: boolean; trade: boolean };
  maintenance: { enabled: boolean; message: string };
}

function NumField({ label, hint, value, min, max, onChange }: { label: string; hint?: string; value: number; min: number; max: number; onChange: (v: number) => void }) {
  return (
    <Field label={label} hint={hint}>
      <input className="admin-input" inputMode="decimal" value={String(value)} onChange={(e) => onChange(Math.max(min, Math.min(max, Math.round(Number(e.target.value) || 0))))} />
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
      <PageHeader eyebrow="Governance" title="Settings & features" sub="Global economics and feature switches. Every change is audited. There are no deposit, withdrawal, staking or cash-conversion settings, by design." actions={<button className="admin-btn-primary" disabled={busy} onClick={save}>{busy ? "Saving…" : "Save settings"}</button>} />
      {msg ? <div className="mb-4"><Alert kind={msg.k}>{msg.t}</Alert></div> : null}
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Features" sub="Switch off parts of the app for everyone">
          <div className="space-y-2">
            {(["farm", "tasks", "friends", "gifts", "trade"] as const).map((k) => (
              <Toggle key={k} label={{ farm: "Farm (passive points)", tasks: "Tasks", friends: "Friends & referrals", gifts: "Gifts", trade: "Simulated trading view" }[k]} checked={c.features[k]} onChange={(b) => up((x) => { x.features[k] = b; })} />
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
            <NumField label="Welcome points" value={c.welcomePoints} min={0} max={10000} onChange={(v) => up((x) => { x.welcomePoints = v; })} />
            <NumField label="Task submissions per day / member" value={c.tasks.submissionsPerDayPerUser} min={1} max={500} onChange={(v) => up((x) => { x.tasks.submissionsPerDayPerUser = v; })} />
          </div>
        </Panel>
        <Panel title="Farm">
          <div className="space-y-3">
            <Toggle label="Farm enabled" checked={c.farm.enabled} onChange={(b) => up((x) => { x.farm.enabled = b; })} />
            <Toggle label="Requires compulsory tasks" hint="Members must finish compulsory tasks before claiming" checked={c.farm.requiresCompulsoryTasks} onChange={(b) => up((x) => { x.farm.requiresCompulsoryTasks = b; })} />
            <div className="grid gap-3 sm:grid-cols-2">
              <NumField label="Rate (points per hour)" value={c.farm.ratePointsPerHour} min={0} max={1000} onChange={(v) => up((x) => { x.farm.ratePointsPerHour = v; })} />
              <NumField label="Max accrual (hours)" value={c.farm.maxAccrualHours} min={1} max={168} onChange={(v) => up((x) => { x.farm.maxAccrualHours = v; })} />
              <NumField label="Min claim interval (minutes)" value={c.farm.minClaimIntervalMinutes} min={0} max={1440} onChange={(v) => up((x) => { x.farm.minClaimIntervalMinutes = v; })} />
              <NumField label="Min claim points" value={c.farm.minClaimPoints} min={1} max={10000} onChange={(v) => up((x) => { x.farm.minClaimPoints = v; })} />
              <NumField label="Daily cap (points)" value={c.farm.dailyCapPoints} min={0} max={1000000} onChange={(v) => up((x) => { x.farm.dailyCapPoints = v; })} />
            </div>
          </div>
        </Panel>
        <Panel title="Referrals">
          <div className="space-y-3">
            <Toggle label="Referrals enabled" checked={c.referrals.enabled} onChange={(b) => up((x) => { x.referrals.enabled = b; })} />
            <Field label="Bonus levels (points per level, comma separated, max 5)" hint="Referral rewards are paid once per qualified action, capped daily.">
              <input className="admin-input" value={c.referrals.levels.join(", ")} onChange={(e) => up((x) => { x.referrals.levels = e.target.value.split(/[,\s]+/).map((s) => Math.max(0, Math.min(10000, Math.round(Number(s) || 0)))).slice(0, 5); })} />
            </Field>
            <NumField label="Daily referral cap (points)" value={c.referrals.dailyCapPoints} min={0} max={100000} onChange={(v) => up((x) => { x.referrals.dailyCapPoints = v; })} />
          </div>
        </Panel>
        <Panel title="Gifts">
          <div className="space-y-3">
            <Toggle label="Gifts enabled" checked={c.gifts.enabled} onChange={(b) => up((x) => { x.gifts.enabled = b; })} />
            <Toggle label="Promo codes enabled" checked={c.gifts.promoEnabled} onChange={(b) => up((x) => { x.gifts.promoEnabled = b; })} />
            <Toggle label="Daily gift requires compulsory tasks" checked={c.gifts.dailyGiftRequiresCompulsoryTasks} onChange={(b) => up((x) => { x.gifts.dailyGiftRequiresCompulsoryTasks = b; })} />
            <NumField label="Daily gift points" value={c.gifts.dailyGiftPoints} min={0} max={10000} onChange={(v) => up((x) => { x.gifts.dailyGiftPoints = v; })} />
          </div>
        </Panel>
        <Panel title="Simulated trading">
          <div className="space-y-3">
            <Toggle label="Simulated trading view enabled" checked={c.trading.enabled} onChange={(b) => up((x) => { x.trading.enabled = b; })} />
            <Toggle label="Simulation paused" hint="Stops new simulated trades" checked={c.trading.simulationPaused} onChange={(b) => up((x) => { x.trading.simulationPaused = b; })} />
            <Field label="Pairs (comma separated, e.g. BTC/USDT)"><input className="admin-input" value={pairs} onChange={(e) => setPairs(e.target.value)} /></Field>
            <Alert kind="info">The trading view is illustrative only. QUANT points are not a cryptocurrency and no real trading, deposits or withdrawals take place.</Alert>
          </div>
        </Panel>
      </div>
      <div className="mt-5 flex justify-end"><button className="admin-btn-primary" disabled={busy} onClick={save}>{busy ? "Saving…" : "Save settings"}</button></div>
    </>
  );
}
