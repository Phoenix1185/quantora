"use client";

import Link from "next/link";
import { useState } from "react";
import { pts, timeAgo } from "@/lib/client";
import { qs, useApi } from "@/components/admin/hooks";
import { Alert, Empty, Loading, PageHeader, Pager, Tag } from "@/components/admin/ui";

interface U {
  id: string;
  telegramId: string;
  username: string | null;
  firstName: string | null;
  status: string;
  isDemo: boolean;
  referralCode: string;
  directReferralCount: number;
  qualifiedAt: string | null;
  lastSeenAt: string | null;
  createdAt: string;
  balances: { main: string; frozen: string };
}
interface Res {
  items: U[];
  total: number;
  page: number;
  pageSize: number;
}

export default function UsersPage() {
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("all");
  const [segment, setSegment] = useState("");
  const [page, setPage] = useState(1);
  const [applied, setApplied] = useState("");
  const url = `/api/admin/users${qs({ q: applied, status: status === "all" ? undefined : status, segment, page, pageSize: 25 })}`;
  const { data, error, loading } = useApi<Res>(url);
  const exportHref = `/api/admin/exports/users${qs({ q: applied, status: status === "all" ? undefined : status, segment })}`;

  return (
    <>
      <PageHeader
        eyebrow="People"
        title="Users"
        sub="Search by Telegram username, first name, referral code or Telegram ID. Demo accounts are throwaway test accounts."
        actions={
          <a className="admin-btn" href={exportHref} download>
            Export CSV
          </a>
        }
      />
      <form
        className="card mb-4 grid gap-3 p-4 sm:grid-cols-[1fr_170px_170px_auto]"
        onSubmit={(e) => {
          e.preventDefault();
          setPage(1);
          setApplied(q.trim());
        }}
      >
        <input className="admin-input" placeholder="Search users…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search users" />
        <select
          className="admin-input"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
          }}
          aria-label="Status"
        >
          <option value="all">All statuses</option>
          <option value="ACTIVE">Active</option>
          <option value="RESTRICTED">Restricted</option>
          <option value="SUSPENDED">Suspended</option>
        </select>
        <select
          className="admin-input"
          value={segment}
          onChange={(e) => {
            setSegment(e.target.value);
            setPage(1);
          }}
          aria-label="Segment"
        >
          <option value="">Everyone</option>
          <option value="qualified">Qualified</option>
          <option value="referrers">Referrers</option>
          <option value="new">New (7 days)</option>
          <option value="demo">Demo accounts</option>
        </select>
        <button className="admin-btn-primary">Search</button>
      </form>

      {error ? <Alert kind="error">{error}</Alert> : loading && !data ? <Loading /> : null}
      {data ? (
        <>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Member</th>
                  <th className="hidden sm:table-cell">Telegram ID</th>
                  <th className="text-right">Main</th>
                  <th className="text-right hidden sm:table-cell">Frozen</th>
                  <th className="hidden md:table-cell">Refs</th>
                  <th>Status</th>
                  <th className="hidden md:table-cell">Joined</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((u) => (
                  <tr key={u.id}>
                    <td>
                      <Link href={`/admin/users/${u.id}`} className="font-medium hover:text-mint">
                        {u.firstName ?? "—"} {u.isDemo ? <span className="ml-1 rounded bg-white/10 px-1.5 py-0.5 text-[10px] text-muted">demo</span> : null}
                      </Link>
                      <div className="text-xs text-muted">{u.username ? `@${u.username}` : u.referralCode}</div>
                    </td>
                    <td className="hidden font-mono text-xs sm:table-cell">{u.telegramId}</td>
                    <td className="text-right font-semibold tabular-nums">{pts(u.balances.main)}</td>
                    <td className="hidden text-right tabular-nums text-muted sm:table-cell">{pts(u.balances.frozen)}</td>
                    <td className="hidden tabular-nums md:table-cell">
                      {u.directReferralCount}
                      {u.qualifiedAt ? <span className="ml-1 text-[10px] text-mint">qualified</span> : null}
                    </td>
                    <td>
                      <Tag value={u.status} />
                    </td>
                    <td className="hidden whitespace-nowrap text-xs text-muted md:table-cell">{timeAgo(u.createdAt)}</td>
                  </tr>
                ))}
                {data.items.length === 0 ? (
                  <tr>
                    <td colSpan={7}>
                      <Empty>No members match.</Empty>
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
          <Pager page={page} total={data.total} pageSize={data.pageSize} onChange={setPage} />
        </>
      ) : null}
    </>
  );
}
