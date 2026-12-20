"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { api, fmtDate } from "@/lib/client";
import { errMsg } from "./hooks";
import { Alert, Field, Panel, Toggle } from "./ui";

export const CATEGORY_LABEL: Record<string, string> = {
  TELEGRAM: "Telegram",
  SOCIAL: "Social media",
  WEBSITE: "Website",
  APP: "App",
  CUSTOM: "Other",
};
export const VERIFICATION_LABEL: Record<string, string> = {
  AUTO_CHANNEL: "Join a Telegram channel/group (auto-checked)",
  VISIT_LINK: "Visit a link (timed auto-check)",
  PROOF: "Upload a screenshot proof (staff review)",
  MANUAL: "Manual / instruction-only (staff review)",
};
export const VERIFICATION_SHORT: Record<string, string> = {
  AUTO_CHANNEL: "Channel join",
  VISIT_LINK: "Link visit",
  PROOF: "Proof upload",
  MANUAL: "Manual",
};

export interface TaskLike {
  id: string;
  title: string;
  description: string;
  instructions: string | null;
  category: string;
  verification: string;
  destinationUrl: string | null;
  chatId: string | null;
  chatLabel: string | null;
  reward: string | number;
  totalSlots: string | number | null;
  budget: string | number | null;
  perUserLimit: number;
  startsAt: string | null;
  endsAt: string | null;
  isCompulsory: boolean;
  isActive: boolean;
  isArchived: boolean;
  sortOrder: number;
  createdAt: string;
}

function toLocal(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
const toIso = (v: string) => (v ? new Date(v).toISOString() : null);
const numOrNull = (v: string) => (v.trim() === "" ? null : Number(v));

interface FormState {
  title: string;
  description: string;
  instructions: string;
  category: string;
  verification: string;
  destinationUrl: string;
  chatId: string;
  chatLabel: string;
  reward: string;
  totalSlots: string;
  budget: string;
  perUserLimit: string;
  startsAt: string;
  endsAt: string;
  isCompulsory: boolean;
  isActive: boolean;
  sortOrder: string;
}

function fromTask(t?: TaskLike | null): FormState {
  return {
    title: t?.title ?? "",
    description: t?.description ?? "",
    instructions: t?.instructions ?? "",
    category: t?.category ?? "TELEGRAM",
    verification: t?.verification ?? "AUTO_CHANNEL",
    destinationUrl: t?.destinationUrl ?? "",
    chatId: t?.chatId ?? "",
    chatLabel: t?.chatLabel ?? "",
    reward: t ? String(t.reward) : "50",
    totalSlots: t?.totalSlots != null ? String(t.totalSlots) : "",
    budget: t?.budget != null ? String(t.budget) : "",
    perUserLimit: String(t?.perUserLimit ?? 1),
    startsAt: toLocal(t?.startsAt ?? null),
    endsAt: toLocal(t?.endsAt ?? null),
    isCompulsory: t?.isCompulsory ?? false,
    isActive: t?.isActive ?? true,
    sortOrder: String(t?.sortOrder ?? 0),
  };
}

export default function TaskEditor({ initial }: { initial?: TaskLike | null }) {
  const router = useRouter();
  const [f, setF] = useState<FormState>(() => fromTask(initial));
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => setF((s) => ({ ...s, [k]: v }));

  const submit = async () => {
    setBusy(true);
    setErr(null);
    const body = {
      title: f.title,
      description: f.description,
      instructions: f.instructions.trim() || null,
      category: f.category,
      verification: f.verification,
      destinationUrl: f.destinationUrl.trim() || null,
      chatId: f.chatId.trim() || null,
      chatLabel: f.chatLabel.trim() || null,
      reward: Number(f.reward),
      totalSlots: numOrNull(f.totalSlots),
      budget: numOrNull(f.budget),
      perUserLimit: Number(f.perUserLimit || 1),
      startsAt: toIso(f.startsAt),
      endsAt: toIso(f.endsAt),
      isCompulsory: f.isCompulsory,
      isActive: f.isActive,
      sortOrder: Number(f.sortOrder || 0),
    };
    try {
      if (initial) {
        await api(`/api/admin/tasks/${initial.id}`, { method: "PATCH", body });
        router.refresh();
        setBusy(false);
      } else {
        const t = await api<{ id: string }>("/api/admin/tasks", { method: "POST", body });
        router.push(`/admin/tasks/${t.id}`);
      }
    } catch (e) {
      setErr(errMsg(e));
      setBusy(false);
    }
  };

  const v = f.verification;
  return (
    <form
      className="grid gap-4 lg:grid-cols-[1fr_320px]"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <div className="space-y-4">
        <Panel title="Task details">
          <div className="space-y-4">
            {err ? <Alert kind="error">{err}</Alert> : null}
            <Field label="Title" hint="3–120 characters">
              <input className="admin-input" required minLength={3} maxLength={120} value={f.title} onChange={(e) => set("title", e.target.value)} />
            </Field>
            <Field label="Description" hint="Shown on the task card. Plain text.">
              <textarea className="admin-input" required minLength={3} maxLength={2000} rows={3} value={f.description} onChange={(e) => set("description", e.target.value)} />
            </Field>
            <Field label="Instructions (optional)" hint="Step-by-step guidance shown in the task sheet.">
              <textarea className="admin-input" rows={3} maxLength={4000} value={f.instructions} onChange={(e) => set("instructions", e.target.value)} />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Category">
                <select className="admin-input" value={f.category} onChange={(e) => set("category", e.target.value)}>
                  {Object.entries(CATEGORY_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                </select>
              </Field>
              <Field label="Verification method">
                <select className="admin-input" value={f.verification} onChange={(e) => set("verification", e.target.value)}>
                  {Object.entries(VERIFICATION_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                </select>
              </Field>
            </div>
            {v === "AUTO_CHANNEL" ? (
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Telegram chat" hint="@channelusername or -100… numeric ID. The bot must be an admin in channels to verify.">
                  <input className="admin-input" value={f.chatId} onChange={(e) => set("chatId", e.target.value)} placeholder="@quantora_updates" />
                </Field>
                <Field label="Display label"><input className="admin-input" value={f.chatLabel} onChange={(e) => set("chatLabel", e.target.value)} placeholder="Join our channel" /></Field>
              </div>
            ) : null}
            {v === "VISIT_LINK" || v === "PROOF" || v === "MANUAL" ? (
              <Field label={v === "VISIT_LINK" ? "Destination URL (required)" : "Destination URL (optional)"} hint="Must start with http:// or https://">
                <input className="admin-input" value={f.destinationUrl} onChange={(e) => set("destinationUrl", e.target.value)} placeholder="https://example.com/page" />
              </Field>
            ) : null}
            {v === "PROOF" ? <p className="text-xs text-muted">Members upload a screenshot (max 5 MB). Duplicate proofs are flagged by SHA-256 hash automatically.</p> : null}
          </div>
        </Panel>
        <Panel title="Schedule & limits">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Starts at (optional)"><input type="datetime-local" className="admin-input" value={f.startsAt} onChange={(e) => set("startsAt", e.target.value)} /></Field>
            <Field label="Ends at (optional)"><input type="datetime-local" className="admin-input" value={f.endsAt} onChange={(e) => set("endsAt", e.target.value)} /></Field>
          </div>
        </Panel>
      </div>
      <div className="space-y-4">
        <Panel title="Reward & budget">
          <div className="space-y-3">
              <Field label="Reward (QUANT, 0.001–10000)" hint="Every task type credits the same QUANT reward ledger."><input className="admin-input" inputMode="decimal" step="0.001" required value={f.reward} onChange={(e) => set("reward", e.target.value.replace(/[^0-9.]/g, ""))} /></Field>
            <Field label="Total slots (optional)" hint="Approvals allowed across all members."><input className="admin-input" inputMode="numeric" value={f.totalSlots} onChange={(e) => set("totalSlots", e.target.value.replace(/\D/g, ""))} /></Field>
              <Field label="QUANT budget (optional)" hint="Hard cap on QUANT paid out for this task."><input className="admin-input" inputMode="decimal" step="0.001" value={f.budget} onChange={(e) => set("budget", e.target.value.replace(/[^0-9.]/g, ""))} /></Field>
            <Field label="Per-member limit (1–10)"><input className="admin-input" inputMode="numeric" value={f.perUserLimit} onChange={(e) => set("perUserLimit", e.target.value.replace(/\D/g, ""))} /></Field>
          </div>
        </Panel>
        <Panel title="Visibility">
          <div className="space-y-2">
            <Toggle label="Active" hint="Visible to members" checked={f.isActive} onChange={(b) => set("isActive", b)} />
            <Toggle label="Compulsory" hint="Members must complete this before the farm or daily gift" checked={f.isCompulsory} onChange={(b) => set("isCompulsory", b)} />
            <Field label="Sort order (lower first)"><input className="admin-input" inputMode="numeric" value={f.sortOrder} onChange={(e) => set("sortOrder", e.target.value.replace(/\D/g, ""))} /></Field>
          </div>
        </Panel>
        <button className="admin-btn-primary w-full" disabled={busy}>{busy ? "Saving…" : initial ? "Save changes" : "Create task"}</button>
        {initial ? <p className="text-center text-[11px] text-muted">Created {fmtDate(initial.createdAt)}</p> : null}
      </div>
    </form>
  );
}
