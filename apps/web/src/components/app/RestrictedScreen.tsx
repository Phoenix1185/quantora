"use client";

import { useState } from "react";
import { api } from "@/lib/client";

/** Keep an appeal available without exposing the rest of a restricted account. */
export function RestrictedScreen({ status }: { status: "RESTRICTED" | "SUSPENDED" }) {
  const [showForm, setShowForm] = useState(false);
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState("");

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (message.trim().length < 2 || sending) return;
    setSending(true);
    setNotice("");
    try {
      await api("/api/me/support", { body: { message: message.trim() } });
      setMessage("");
      setNotice("Your message was sent to support. Replies will also be sent in the bot chat.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not send your message. Please try again.");
    } finally {
      setSending(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-[100dvh] max-w-md flex-col items-center justify-center px-6 py-10 text-center">
      <h1 className="text-2xl font-semibold">Account {status === "SUSPENDED" ? "suspended" : "restricted"}</h1>
      <p className="mt-4 text-base leading-relaxed">Only one account per person is allowed. Contact support if you think a restriction is a mistake.</p>
      <button className="btn-ghost mt-6" onClick={() => setShowForm((open) => !open)} aria-expanded={showForm}>Contact support</button>
      {showForm ? (
        <form onSubmit={send} className="mt-4 w-full space-y-3 text-left">
          <label htmlFor="appeal" className="text-sm text-muted">Your message</label>
          <textarea id="appeal" className="input min-h-28 w-full" value={message} onChange={(e) => setMessage(e.target.value)} maxLength={2000} required minLength={2} />
          <button className="btn-primary w-full" disabled={sending || message.trim().length < 2}>{sending ? "Sending…" : "Send to support"}</button>
        </form>
      ) : null}
      {notice ? <p role="status" className="mt-3 text-sm text-muted">{notice}</p> : null}
    </main>
  );
}
