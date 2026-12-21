"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode, type SVGProps } from "react";
import { copyText } from "@/lib/client";

/* ------------------------------ Icons ------------------------------ */
type IconProps = SVGProps<SVGSVGElement> & { size?: number };
const base = (p: IconProps) => ({ width: p.size ?? 20, height: p.size ?? 20, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, ...p });

export const IconFarm = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M12 22V10" />
    <path d="M12 10C12 6 9 3 4 3c0 5 3 7 8 7Z" />
    <path d="M12 14c0-3.5 2.5-6 7-6 0 4-2.5 6-7 6Z" />
  </svg>
);
export const IconTasks = (p: IconProps) => (
  <svg {...base(p)}>
    <rect x="4" y="4" width="16" height="17" rx="3" />
    <path d="m8 11 2.2 2.2L14 9.5" />
    <path d="M8 16.5h8" />
  </svg>
);
export const IconTrade = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M3 17l5-5 4 3 6-7" />
    <path d="M14 8h4v4" />
  </svg>
);
export const IconFriends = (p: IconProps) => (
  <svg {...base(p)}>
    <circle cx="9" cy="8" r="3.2" />
    <path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6" />
    <path d="M16 5.2a3 3 0 0 1 0 5.6" />
    <path d="M18.5 14.4A5.2 5.2 0 0 1 21 19.5" />
  </svg>
);
export const IconGift = (p: IconProps) => (
  <svg {...base(p)}>
    <rect x="3.5" y="8" width="17" height="4" rx="1" />
    <path d="M5 12v8.5h14V12M12 8v12.5" />
    <path d="M12 8C10.5 5 9.4 4 8 4a2 2 0 0 0 0 4h4ZM12 8c1.5-3 2.6-4 4-4a2 2 0 0 1 0 4h-4Z" />
  </svg>
);
export const IconUser = (p: IconProps) => (
  <svg {...base(p)}>
    <circle cx="12" cy="8" r="3.5" />
    <path d="M5 20.5c0-3.9 3.1-7 7-7s7 3.1 7 7" />
  </svg>
);
export const IconCopy = (p: IconProps) => (
  <svg {...base(p)}>
    <rect x="9" y="9" width="11" height="11" rx="2" />
    <path d="M15 9V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h3" />
  </svg>
);
export const IconCheck = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="m5 12.5 4.5 4.5L19 7.5" />
  </svg>
);
export const IconX = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M6 6l12 12M18 6 6 18" />
  </svg>
);
export const IconChevron = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="m9 6 6 6-6 6" />
  </svg>
);
export const IconExternal = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M14 4h6v6" />
    <path d="M20 4 11 13" />
    <path d="M18 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h5" />
  </svg>
);
export const IconClock = (p: IconProps) => (
  <svg {...base(p)}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 7.5V12l3 2" />
  </svg>
);
export const IconInfo = (p: IconProps) => (
  <svg {...base(p)}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 11v5.5M12 7.8v.2" />
  </svg>
);
export const IconShield = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M12 3 5 6v5.5c0 4.5 3 7.8 7 9.5 4-1.7 7-5 7-9.5V6l-7-3Z" />
    <path d="m9 12 2 2 4-4" />
  </svg>
);
export const IconSpark = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1" />
    <circle cx="12" cy="12" r="3" />
  </svg>
);
export const IconBot = (p: IconProps) => (
  <svg {...base(p)}>
    <rect x="4" y="8" width="16" height="12" rx="4" />
    <path d="M12 8V4.5M12 4.5h.01" />
    <circle cx="9" cy="13.5" r="1" fill="currentColor" />
    <circle cx="15" cy="13.5" r="1" fill="currentColor" />
    <path d="M9.5 17h5" />
    <path d="M2 13v3M22 13v3" />
  </svg>
);
export const IconSend = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M21 3 10 14" />
    <path d="m21 3-7 18-4-7-7-4 18-7Z" />
  </svg>
);
export const IconRefresh = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M20 11a8 8 0 0 0-14.6-4.6L4 8" />
    <path d="M4 4v4h4" />
    <path d="M4 13a8 8 0 0 0 14.6 4.6L20 16" />
    <path d="M20 20v-4h-4" />
  </svg>
);
export const IconLock = (p: IconProps) => (
  <svg {...base(p)}>
    <rect x="5" y="10.5" width="14" height="10" rx="2.5" />
    <path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" />
  </svg>
);

/* ------------------------------ Toast ------------------------------ */
type ToastKind = "success" | "error" | "info";
interface ToastItem {
  id: number;
  text: string;
  kind: ToastKind;
}
const ToastCtx = createContext<(text: string, kind?: ToastKind) => void>(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const idRef = useRef(0);
  const push = useCallback((text: string, kind: ToastKind = "info") => {
    const id = ++idRef.current;
    setItems((s) => [...s.slice(-2), { id, text, kind }]);
    setTimeout(() => setItems((s) => s.filter((t) => t.id !== id)), 3800);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 top-3 z-[60] flex flex-col items-center gap-2 px-4" role="status" aria-live="polite">
        {items.map((t) => (
          <div
            key={t.id}
            className={`pointer-events-auto flex max-w-md items-center gap-2 rounded-full border px-4 py-2.5 text-sm shadow-lg backdrop-blur ${
              t.kind === "success" ? "border-mint/30 bg-mint/15 text-mint" : t.kind === "error" ? "border-danger/30 bg-danger/15 text-danger" : "border-white/10 bg-surface/95 text-text"
            }`}
          >
            {t.kind === "success" ? <IconCheck size={16} /> : t.kind === "error" ? <IconInfo size={16} /> : null}
            <span>{t.text}</span>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

/* ------------------------------ Sheet ------------------------------ */
export function Sheet({ open, onClose, title, children, footer }: { open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <>
      <div className="scrim" onClick={onClose} aria-hidden />
      <div className="sheet" role="dialog" aria-modal="true" aria-label={title}>
        <div className="grabber" />
        <div className="mb-4 flex min-w-0 items-start justify-between gap-3">
          <h3 className="min-w-0 break-words text-lg font-semibold [overflow-wrap:anywhere]">{title}</h3>
          <button onClick={onClose} className="shrink-0 rounded-full p-2 text-muted hover:bg-white/10 hover:text-text" aria-label="Close">
            <IconX size={18} />
          </button>
        </div>
        {children}
        {footer ? <div className="sticky bottom-0 mt-4 bg-deep pt-3">{footer}</div> : null}
      </div>
    </>
  );
}

/* ------------------------------ Bits ------------------------------ */
export function Spinner({ size = 18 }: { size?: number }) {
  return <span className="inline-block animate-spin rounded-full border-2 border-current border-r-transparent align-[-2px]" style={{ width: size, height: size }} aria-label="Loading" />;
}

export function Avatar({ src, name, size = 40, className = "" }: { src?: string | null; name: string; size?: number; className?: string }) {
  const initials = name
    .split(/\s+/)
    .map((p) => p[0])
    .filter(Boolean)
    .slice(0, 2)
    .join("")
    .toUpperCase();
  if (src) return <img src={src} alt={name} width={size} height={size} className={`shrink-0 rounded-full object-cover ring-2 ring-white/10 ${className}`} style={{ width: size, height: size }} />;
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-violet/70 to-mint-deep/70 font-display font-bold text-ink ring-2 ring-white/10 ${className}`}
      style={{ width: size, height: size, fontSize: size * 0.36 }}
      aria-label={name}
    >
      {initials || "Q"}
    </span>
  );
}

export function Progress({ value, className = "" }: { value: number; className?: string }) {
  const v = Math.max(0, Math.min(100, value));
  return (
    <div className={`h-2 w-full overflow-hidden rounded-full bg-white/[0.07] ${className}`} role="progressbar" aria-valuenow={Math.round(v)} aria-valuemin={0} aria-valuemax={100}>
      <div className="h-full rounded-full bg-gradient-to-r from-mint-deep to-mint transition-[width] duration-500" style={{ width: `${v}%` }} />
    </div>
  );
}

export function CopyButton({ text, label = "Copy", onDone, className = "" }: { text: string; label?: string; onDone?: () => void; className?: string }) {
  const toast = useToast();
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className={className || "btn-ghost btn-sm"}
      onClick={async () => {
        const ok = await copyText(text);
        toast(ok ? "Copied to clipboard" : "Could not copy", ok ? "success" : "error");
        if (ok) {
          setDone(true);
          onDone?.();
          setTimeout(() => setDone(false), 1600);
        }
      }}
      aria-label={`${label}: ${text}`}
    >
      {done ? <IconCheck size={15} /> : <IconCopy size={15} />}
      {done ? "Copied" : label}
    </button>
  );
}

const STATUS_STYLE: Record<string, string> = {
  APPROVED: "bg-mint/15 text-mint",
  SUBMITTED: "bg-gold/15 text-gold",
  UNDER_REVIEW: "bg-violet/20 text-[#b9d4ff]",
  REJECTED: "bg-danger/15 text-danger",
  RESUBMISSION_REQUESTED: "bg-gold/15 text-gold",
  EXPIRED: "bg-white/10 text-muted",
  OPEN: "bg-gold/15 text-gold",
  PENDING: "bg-violet/20 text-[#b9d4ff]",
  RESOLVED: "bg-mint/15 text-mint",
  CLOSED: "bg-white/10 text-muted",
  ACTIVE: "bg-mint/15 text-mint",
  RESTRICTED: "bg-gold/15 text-gold",
  SUSPENDED: "bg-danger/15 text-danger",
};
export function StatusBadge({ status }: { status: string }) {
  return <span className={`badge ${STATUS_STYLE[status] ?? "bg-white/10 text-muted"}`}>{status.replace(/_/g, " ").toLowerCase()}</span>;
}

export function EmptyState({ icon, title, body, action }: { icon?: ReactNode; title: string; body?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed border-white/10 px-6 py-10 text-center">
      {icon ? <div className="text-muted">{icon}</div> : null}
      <p className="font-display font-semibold">{title}</p>
      {body ? <p className="max-w-xs text-sm text-muted">{body}</p> : null}
      {action}
    </div>
  );
}

export function Skeleton({ className = "" }: { className?: string }) {
  return <div className={`skeleton ${className}`} />;
}

export function Disclaimer({ children }: { children?: ReactNode }) {
  return (
    <div className="flex gap-2.5 rounded-md border border-white/[0.06] bg-white/[0.02] p-3 text-[11px] leading-relaxed text-muted">
      <IconShield size={16} className="mt-0.5 shrink-0 text-mint/80" />
      <p>{children ?? "QUANT is the in-app reward balance for farm claims, verified tasks, gifts and referrals. Account rails are shown separately when connected."}</p>
    </div>
  );
}

export function SectionTitle({ eyebrow, title, right }: { eyebrow?: string; title: string; right?: ReactNode }) {
  return (
    <div className="mb-3 flex items-end justify-between gap-3">
      <div>
        {eyebrow ? <p className="eyebrow mb-1">{eyebrow}</p> : null}
        <h2 className="text-lg font-semibold">{title}</h2>
      </div>
      {right}
    </div>
  );
}

export function useCountdown(target: string | null | undefined, tickMs = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!target) return;
    const id = setInterval(() => setNow(Date.now()), tickMs);
    return () => clearInterval(id);
  }, [target, tickMs]);
  if (!target) return 0;
  return Math.max(0, new Date(target).getTime() - now);
}

export function fmtDuration(ms: number): string {
  const s = Math.ceil(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return `${h}h ${String(m).padStart(2, "0")}m`;
  return `${m}:${String(sec).padStart(2, "0")}`;
}
