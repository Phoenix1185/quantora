"use client";

import { useEffect, useState, type ReactNode } from "react";

export function PageHeader({ eyebrow, title, sub, actions }: { eyebrow?: string; title: string; sub?: string; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        {eyebrow ? <p className="eyebrow mb-1">{eyebrow}</p> : null}
        <h1 className="text-2xl font-bold">{title}</h1>
        {sub ? <p className="mt-1 max-w-2xl text-sm text-muted">{sub}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export function Panel({ title, sub, actions, children, className = "" }: { title?: string; sub?: string; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`card p-5 ${className}`}>
      {title ? (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-semibold">{title}</h2>
            {sub ? <p className="text-xs text-muted">{sub}</p> : null}
          </div>
          {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
        </div>
      ) : null}
      {children}
    </section>
  );
}

export function Kpi({ label, value, hint, tone = "text" }: { label: string; value: ReactNode; hint?: string; tone?: "text" | "mint" | "gold" | "danger" | "violet" }) {
  const c = tone === "mint" ? "text-mint" : tone === "gold" ? "text-gold" : tone === "danger" ? "text-danger" : tone === "violet" ? "text-[#b9a3ff]" : "text-text";
  return (
    <div className="stat">
      <p className="stat-label">{label}</p>
      <p className={`mt-1 font-display text-2xl font-bold tabular-nums ${c}`}>{value}</p>
      {hint ? <p className="mt-0.5 text-[11px] text-muted">{hint}</p> : null}
    </div>
  );
}

export function Field({ label, hint, children, className = "" }: { label: string; hint?: string; children: ReactNode; className?: string }) {
  return (
    <label className={`block ${className}`}>
      <span className="label">{label}</span>
      {children}
      {hint ? <span className="mt-1 block text-[11px] text-muted">{hint}</span> : null}
    </label>
  );
}

export function Toggle({ checked, onChange, label, hint, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={checked} disabled={disabled} onClick={() => onChange(!checked)} className="flex w-full items-center justify-between gap-4 rounded-md border border-white/[0.06] bg-white/[0.02] px-3.5 py-3 text-left disabled:opacity-50">
      <span>
        <span className="block text-sm font-medium">{label}</span>
        {hint ? <span className="block text-[11px] text-muted">{hint}</span> : null}
      </span>
      <span className={`relative h-6 w-11 shrink-0 rounded-full transition ${checked ? "bg-mint" : "bg-white/15"}`}>
        <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-ink shadow transition-all ${checked ? "left-[22px]" : "left-0.5"}`} />
      </span>
    </button>
  );
}

export function Pager({ page, total, pageSize, onChange }: { page: number; total: number; pageSize: number; onChange: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return null;
  return (
    <div className="mt-3 flex items-center justify-between text-xs text-muted">
      <span>
        Page {page} of {pages} · {total.toLocaleString()} rows
      </span>
      <div className="flex gap-2">
        <button className="admin-btn" disabled={page <= 1} onClick={() => onChange(page - 1)}>
          Prev
        </button>
        <button className="admin-btn" disabled={page >= pages} onClick={() => onChange(page + 1)}>
          Next
        </button>
      </div>
    </div>
  );
}

export function Modal({ open, title, onClose, children, footer }: { open: boolean; title: string; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} aria-hidden />
      <div className="relative max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-lg border border-white/10 bg-deep p-6 shadow-2xl" role="dialog" aria-modal="true" aria-label={title}>
        <div className="mb-4 flex items-start justify-between gap-3">
          <h3 className="font-display text-lg font-semibold">{title}</h3>
          <button className="rounded-full p-1.5 text-muted hover:bg-white/10" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
        {children}
        {footer ? <div className="mt-5 flex justify-end gap-2">{footer}</div> : null}
      </div>
    </div>
  );
}

export function ConfirmModal({ open, title, body, confirmLabel = "Confirm", danger, onConfirm, onClose, busy, requireText }: { open: boolean; title: string; body: ReactNode; confirmLabel?: string; danger?: boolean; onConfirm: () => void; onClose: () => void; busy?: boolean; requireText?: string }) {
  const [typed, setTyped] = useState("");
  useEffect(() => {
    if (!open) setTyped("");
  }, [open]);
  const blocked = requireText ? typed !== requireText : false;
  return (
    <Modal
      open={open}
      title={title}
      onClose={onClose}
      footer={
        <>
          <button className="admin-btn" onClick={onClose}>
            Cancel
          </button>
          <button className={danger ? "admin-btn-danger" : "admin-btn-primary"} disabled={busy || blocked} onClick={onConfirm}>
            {busy ? "Working…" : confirmLabel}
          </button>
        </>
      }
    >
      <div className="space-y-3 text-sm text-muted">{body}</div>
      {requireText ? (
        <input className="admin-input mt-3" placeholder={`Type ${requireText} to confirm`} value={typed} onChange={(e) => setTyped(e.target.value)} aria-label={`Type ${requireText}`} />
      ) : null}
    </Modal>
  );
}

export function Drawer({ open, title, onClose, children, width = "max-w-xl" }: { open: boolean; title: string; onClose: () => void; children: ReactNode; width?: string }) {
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50">
      <div className="absolute inset-0 bg-black/60" onClick={onClose} aria-hidden />
      <aside className={`absolute inset-y-0 right-0 flex w-full ${width} flex-col overflow-y-auto border-l border-white/10 bg-deep p-6 shadow-2xl`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="mb-4 flex items-start justify-between gap-3">
          <h3 className="font-display text-lg font-semibold">{title}</h3>
          <button className="rounded-full p-1.5 text-muted hover:bg-white/10" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
        {children}
      </aside>
    </div>
  );
}

const BADGE: Record<string, string> = {
  APPROVED: "bg-mint/15 text-mint",
  SUBMITTED: "bg-gold/15 text-gold",
  UNDER_REVIEW: "bg-violet/20 text-[#c4b1ff]",
  REJECTED: "bg-danger/15 text-danger",
  RESUBMISSION_REQUESTED: "bg-gold/15 text-gold",
  EXPIRED: "bg-white/10 text-muted",
  OPEN: "bg-gold/15 text-gold",
  PENDING: "bg-violet/20 text-[#c4b1ff]",
  RESOLVED: "bg-mint/15 text-mint",
  CLOSED: "bg-white/10 text-muted",
  ACTIVE: "bg-mint/15 text-mint",
  RESTRICTED: "bg-gold/15 text-gold",
  SUSPENDED: "bg-danger/15 text-danger",
  QUEUED: "bg-gold/15 text-gold",
  SENDING: "bg-gold/15 text-gold",
  SENT: "bg-mint/15 text-mint",
  DRAFT: "bg-white/10 text-muted",
  SCHEDULED: "bg-violet/20 text-[#c4b1ff]",
  PAUSED: "bg-white/10 text-muted",
  FAILED: "bg-danger/15 text-danger",
  CANCELLED: "bg-white/10 text-muted",
  BLOCKED: "bg-white/10 text-muted",
  DEAD: "bg-danger/15 text-danger",
  LOW: "bg-white/10 text-muted",
  NORMAL: "bg-white/10 text-muted",
  HIGH: "bg-gold/15 text-gold",
  URGENT: "bg-danger/15 text-danger",
};
export function Tag({ value }: { value: string }) {
  return <span className={`badge ${BADGE[value] ?? "bg-white/10 text-muted"}`}>{value.replace(/_/g, " ").toLowerCase()}</span>;
}

export function Alert({ kind = "error", children }: { kind?: "error" | "ok" | "warn" | "info"; children: ReactNode }) {
  const c = kind === "error" ? "border-danger/30 bg-danger/10 text-danger" : kind === "ok" ? "border-mint/30 bg-mint/10 text-mint" : kind === "warn" ? "border-gold/30 bg-gold/10 text-gold" : "border-white/10 bg-white/[0.03] text-muted";
  return <div className={`rounded-md border p-3 text-sm ${c}`} role={kind === "error" ? "alert" : "status"}>{children}</div>;
}

export function Loading({ rows = 4 }: { rows?: number }) {
  return (
    <div className="space-y-2">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="skeleton h-10 w-full" />
      ))}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="rounded-md border border-dashed border-white/10 p-6 text-center text-sm text-muted">{children}</p>;
}

/** Simple inline sparkline for 14-day series. */
export function Spark({ data, tone = "#35F2B3", height = 48 }: { data: number[]; tone?: string; height?: number }) {
  const w = 240;
  const max = Math.max(1, ...data);
  const step = data.length > 1 ? w / (data.length - 1) : w;
  const pts = data.map((v, i) => `${(i * step).toFixed(1)},${(height - 4 - (v / max) * (height - 8)).toFixed(1)}`).join(" ");
  return (
    <svg viewBox={`0 0 ${w} ${height}`} className="h-12 w-full" preserveAspectRatio="none" role="img" aria-label="Trend">
      <polyline points={`0,${height} ${pts} ${w},${height}`} fill={tone} opacity="0.12" stroke="none" />
      <polyline points={pts} fill="none" stroke={tone} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

export function ProgressBar({ value }: { value: number }) {
  const v = Math.max(0, Math.min(100, value));
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-white/10" role="progressbar" aria-valuenow={Math.round(v)} aria-valuemin={0} aria-valuemax={100}>
      <div className="h-full rounded-full bg-mint transition-all" style={{ width: `${v}%` }} />
    </div>
  );
}
