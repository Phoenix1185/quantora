"use client";

import Link from "next/link";

export default function UserDetailError({ reset }: { reset: () => void }) {
  return (
    <div className="card mx-auto max-w-xl p-6 text-center">
      <p className="eyebrow">Admin user detail</p>
      <h1 className="mt-2 font-display text-xl font-semibold">This account could not be loaded</h1>
      <p className="mt-2 text-sm text-muted">The account record is still safe. Refresh the detail view or return to the user list.</p>
      <div className="mt-5 flex justify-center gap-2">
        <button className="admin-btn-primary" onClick={() => reset()}>Try again</button>
        <Link className="admin-btn" href="/admin/users">Back to users</Link>
      </div>
    </div>
  );
}
