"use client";
import { useState } from "react";
import { Bot, PhoneIncoming, PhoneMissed, PhoneOutgoing, Plus } from "lucide-react";
import { channelLabels } from "@/lib/config";
import { callLength, cn, dateTime } from "@/lib/format";
import { actions, useVisible } from "@/lib/store";
import type { CallChannel, CallOutcome } from "@/lib/types";
import { Badge, Button, Card, Empty, Field, Form, Input, Modal, PageHeader, Segmented, Select, Textarea, toast } from "@/components/ui";
import { LiveCall } from "./ai-call";
import { WhatsAppTabs } from "@/components/whatsapp-tabs";

export function CallsView() {
  const { calls, clients, everyone, users } = useVisible();
  const [filter, setFilter] = useState<"all" | "ai" | "missed">("all");
  const [logging, setLogging] = useState(false);
  const shown = calls.filter((c) => filter === "all" || (filter === "ai" ? c.handledBy === "AI" : c.outcome === "MISSED" && c.state === "DONE")).sort((a, b) => b.at - a.at);
  const aiSeconds = calls.filter((c) => c.handledBy === "AI").reduce((n, c) => n + c.seconds, 0);
  const nameOf = (id: string) => everyone.find((c) => c.id === id)?.name ?? "Client of a colleague";
  return (
    <>
      <WhatsAppTabs />
      <PageHeader title="Calls" subtitle={`AI has talked ${callLength(aiSeconds)} minutes in the calls below`} action={<Button variant="primary" disabled={!clients.length} onClick={() => setLogging(true)}><Plus size={16} /> Log a call</Button>} />
      <div className="mb-4"><Segmented label="Show" options={[["all", "All"], ["ai", "Handled by AI"], ["missed", "Missed"]]} value={filter} onChange={setFilter} /></div>
      <Card tour="calls">
        {!shown.length ? <Empty>No calls here.</Empty> : <ul className="divide-y divide-line">{shown.map((c) => {
          const missed = c.outcome === "MISSED" && c.state === "DONE", Icon = missed ? PhoneMissed : c.direction === "IN" ? PhoneIncoming : PhoneOutgoing;
          return (
            <li key={c.id} className="flex gap-3 py-4 text-sm">
              <span className={cn("grid size-9 shrink-0 place-items-center rounded-full", missed ? "bg-brand-soft text-brand-dark" : c.handledBy === "AI" ? "bg-sky-soft text-sky-dark" : "bg-leaf-soft text-leaf-dark")}><Icon size={16} aria-hidden /></span>
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2"><span className="font-semibold">{nameOf(c.clientId)}</span>{c.handledBy === "AI" && <Badge tone="blue"><Bot size={12} aria-hidden /> AI</Badge>}{missed && <Badge tone="red">{c.direction === "IN" ? "Missed" : "No answer"}</Badge>}<LiveCall call={c} /></p>
                <p className="text-muted">{dateTime(c.at)}, {channelLabels[c.channel]}, {users.find((u) => u.id === c.userId)?.name}{c.outcome === "ANSWERED" && `, ${callLength(c.seconds)}`}</p>
                {c.summary && <p className="mt-1 whitespace-pre-wrap">{c.summary}</p>}
                {c.transcript.length > 0 && <details className="mt-1"><summary className="font-semibold text-brand">Read the conversation</summary><ul className="mt-2 space-y-1.5 border-s-2 border-line ps-3">{c.transcript.map((t, i) => <li key={i}><b className="font-semibold">{t.who === "AI" ? "AI" : t.who === "CLIENT" ? "Client" : "Agent"}:</b> {t.text}</li>)}</ul></details>}
              </div>
            </li>
          );
        })}</ul>}
      </Card>
      {logging && (
        <Modal title="Log a call" onClose={() => setLogging(false)}>
          <Form submitLabel="Save call" onCancel={() => setLogging(false)} onSubmit={async (v) => { await actions.logCall({ clientId: v.clientId, direction: v.direction as "IN" | "OUT", channel: v.channel as CallChannel, outcome: v.outcome as CallOutcome, summary: v.summary, minutes: Number(v.minutes) }); toast("Call saved"); setLogging(false); }}>
            <Field label="Client"><Select name="clientId" required>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Who called"><Select name="direction"><option value="OUT">I called</option><option value="IN">The client called</option></Select></Field>
              <Field label="How"><Select name="channel"><option value="PHONE">Phone</option><option value="WHATSAPP">WhatsApp</option></Select></Field>
              <Field label="Result"><Select name="outcome"><option value="ANSWERED">We talked</option><option value="MISSED">No answer</option></Select></Field>
              <Field label="Minutes"><Input name="minutes" type="number" min={0} max={600} step="any" defaultValue={1} required /></Field>
            </div>
            <Field label="What was said"><Textarea name="summary" maxLength={2000} /></Field>
          </Form>
        </Modal>
      )}
    </>
  );
}
