"use client";
import { useState } from "react";
import { Send } from "lucide-react";
import { dateTime } from "@/lib/format";
import { useVisible } from "@/lib/store";
import { useFeed } from "@/lib/use-feed";
import { attempt, Avatar, Button, Empty } from "./ui";

/** One line to write in; Enter sends. */
export function Writer({ label, onSend }: { label: string; onSend: (text: string) => Promise<unknown> }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const send = async () => { if (busy || !text.trim()) return; setBusy(true); if (await attempt(() => onSend(text))) setText(""); setBusy(false); };
  return (
    <div className="flex items-end gap-2">
      <textarea dir="auto" aria-label={label} placeholder={label} rows={1} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(); } }} className="field-sizing-content max-h-36 min-h-11 flex-1 resize-none rounded-3xl border border-navy/20 bg-silk px-4 py-2.5 text-sm outline-none focus:border-gold" />
      <Button variant="primary" aria-label="Send" disabled={busy || !text.trim()} onClick={send} className="size-11 p-0!"><Send size={17} /></Button>
    </div>
  );
}
export function Comments({ kind, id, version, onSend }: { kind: "card" | "ticket"; id: string; version: number; onSend: (text: string) => Promise<unknown> }) {
  const { users } = useVisible();
  const { items, error } = useFeed(kind, id, version);
  const nameOf = (x: string) => users.find((u) => u.id === x)?.name ?? "Someone";
  return (
    <section className="mt-5 border-t border-line pt-4">
      <h3 className="mb-3 text-sm font-semibold">Comments</h3>
      {!items ? <Empty>{error || "Loading…"}</Empty> : <ul className="mb-3 space-y-3">{items.map((c) => <li key={c.id} className="flex gap-3 text-sm"><Avatar name={nameOf(c.userId)} size="size-8" /><span className="min-w-0"><span className="font-semibold">{nameOf(c.userId)}</span> <span className="text-xs text-muted">{dateTime(c.at)}</span><span dir="auto" className="block whitespace-pre-wrap break-words">{c.body}</span></span></li>)}</ul>}
      <Writer label="Write a comment" onSend={onSend} />
    </section>
  );
}
