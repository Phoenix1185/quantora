"use client";

import { useState } from "react";
import { fmtDate } from "@/lib/client";
import { qs, useApi } from "@/components/admin/hooks";
import { Alert, Empty, Loading, PageHeader, Pager, Tag } from "@/components/admin/ui";

interface Row {
  id: string;
  createdAt: string;
  actorType: string;
  actorLabel: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  before: unknown;
  after: unknown;
  ip: string | null;
}
interface Res {
  items: Row[];
  total: number;
  page: number;
  pageSize: number;
}

export default function ActivityPage() {
  const [q, setQ] = useState("");
  const [actorType, setActorType] = useState("all");
  const [entityType, setEntityType] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [applied, setApplied] = useState({ q: "", entityType: "", from: "", to: "" });
  const [page, setPage] = useState(1);
  const { data, error, loading } = useApi<Res>(`/api/admin/audit${qs({ q: applied.q, actorType: actorType === "all" ? undefined : actorType, entityType: applied.entityType, from: applied.from, to: applied.to, page })}`);

  return (
    <>
      <PageHeader eyebrow="Governance" title="Activity log" sub="Recorded member, staff and system events. Not every interaction is logged." />
      <form
        className="card mb-4 grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-6"
        onSubmit={(e) => { e.preventDefault(); setPage(1); setApplied({ q: q.trim(), entityType: entityType.trim(), from, to }); }}
      >
        <input className="admin-input" placeholder="Search action, actor, id…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search" />
        <select className="admin-input" value={actorType} onChange={(e) => { setPage(1); setActorType(e.target.value); }} aria-label="Actor type">
          <option value="all">Any actor</option>
          <option value="USER">Member</option>
          <option value="ADMIN">Staff</option>
          <option value="SYSTEM">System</option>
          <option value="BOT">Bot</option>
        </select>
        <input className="admin-input" placeholder="Entity type e.g. User" value={entityType} onChange={(e) => setEntityType(e.target.value)} aria-label="Entity type" />
        <input type="date" className="admin-input" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="From date" />
        <input type="date" className="admin-input" value={to} onChange={(e) => setTo(e.target.value)} aria-label="To date" />
        <button className="admin-btn-primary">Filter</button>
      </form>
      {error ? <Alert kind="error">{error}</Alert> : loading && !data ? <Loading /> : null}
      {data ? (
        <>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>When</th><th>Actor</th><th>Action</th><th>Entity</th><th>Details</th></tr></thead>
              <tbody>
                {data.items.map((r) => (
                  <tr key={r.id}>
                    <td className="whitespace-nowrap text-xs text-muted">{fmtDate(r.createdAt)}</td>
                    <td><Tag value={r.actorType} /> <span className="text-xs">{r.actorLabel ?? ""}</span></td>
                    <td className="font-mono text-xs">{r.action}</td>
                    <td className="text-xs text-muted">{r.entityType}{r.entityId ? <span className="block font-mono">{r.entityId.slice(0, 14)}…</span> : null}</td>
                    <td className="max-w-[320px] text-xs">
                      <details>
                        <summary className="cursor-pointer text-mint">View</summary>
                        <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap break-all rounded bg-black/40 p-2 text-[10px] text-muted">{JSON.stringify({ before: r.before, after: r.after, ip: r.ip }, null, 2)}</pre>
                      </details>
                    </td>
                  </tr>
                ))}
                {data.items.length === 0 ? <tr><td colSpan={5}><Empty>No matching entries.</Empty></td></tr> : null}
              </tbody>
            </table>
          </div>
          <Pager page={page} total={data.total} pageSize={data.pageSize} onChange={setPage} />
        </>
      ) : null}
    </>
  );
}
