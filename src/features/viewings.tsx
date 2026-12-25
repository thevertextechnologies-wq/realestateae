"use client";
import { useState } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { canOpen, viewingLabels } from "@/lib/config";
import { addDays, cn, isoDay, time, weekday } from "@/lib/format";
import { actions, useNow, useVisible } from "@/lib/store";
import type { Viewing, ViewingStatus } from "@/lib/types";
import { Badge, Button, Card, Empty, Field, Form, Modal, PageHeader, Select, Textarea, TextButton, toast } from "@/components/ui";
import { ViewingModal } from "./forms";

export function ViewingsView() {
  const { viewings, leads, everyone: clients, listings, users, me } = useVisible();
  const now = useNow(), today = isoDay(now);
  const [week, setWeek] = useState(0);
  const [adding, setAdding] = useState(false);
  const [closing, setClosing] = useState<Viewing | null>(null);
  const start = addDays(today, week * 7);
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  const waiting = viewings.filter((v) => v.status === "PLANNED" && v.startsAt < now - 3_600_000);
  const clientOf = (v: Viewing) => clients.find((c) => c.id === leads.find((l) => l.id === v.leadId)?.clientId);
  const item = (v: Viewing) => {
    const client = clientOf(v);
    return (
      <div className={cn("rounded-2xl border border-s-4 border-navy/8 bg-silk p-3 text-sm", { PLANNED: "border-s-violet", DONE: "border-s-leaf", CANCELLED: "border-s-navy/30", NO_SHOW: "border-s-brand" }[v.status])}>
        <p className="flex flex-wrap items-center justify-between gap-1"><span className="font-bold tabular-nums">{time(v.startsAt)}</span>{v.status !== "PLANNED" ? <Badge tone={v.status === "DONE" ? "green" : "grey"}>{viewingLabels[v.status]}</Badge> : null}</p>
        {canOpen(me.role, "/leads") ? <Link href={`/leads/${v.leadId}`} className="mt-1 block font-semibold hover:text-brand">{client?.name}</Link> : <p className="mt-1 font-semibold">{client?.name}</p>}
        <Link href={`/listings/${v.listingId}`} className="block text-muted hover:text-brand">{listings.find((l) => l.id === v.listingId)?.building}</Link>
        <p className="text-muted">{users.find((u) => u.id === v.agentId)?.name}</p>
        {v.feedback && <p className="mt-1">{v.feedback}</p>}
        {v.status === "PLANNED" && <TextButton onClick={() => setClosing(v)}>Record result</TextButton>}
      </div>
    );
  };
  return (
    <>
      <PageHeader title="Viewings" subtitle="All times are Dubai time" action={<Button variant="primary" onClick={() => setAdding(true)}><Plus size={16} /> Book viewing</Button>} />
      {waiting.length > 0 && <Card title="Waiting for a result" section="/viewings" className="mb-5"><ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{waiting.map((v) => <li key={v.id}><p className="mb-1 text-xs font-semibold text-muted">{weekday(isoDay(v.startsAt))}</p>{item(v)}</li>)}</ul></Card>}
      <div className="mb-4 flex items-center gap-2">
        <Button aria-label="Earlier" className="size-10 p-0!" onClick={() => setWeek(week - 1)}><ChevronLeft size={18} /></Button>
        <Button aria-label="Later" className="size-10 p-0!" onClick={() => setWeek(week + 1)}><ChevronRight size={18} /></Button>
        {week !== 0 && <Button onClick={() => setWeek(0)}>Today</Button>}
        <span className="text-sm font-semibold">{weekday(days[0])} to {weekday(days[6])}</span>
      </div>
      <div className="-mx-3 overflow-x-auto px-3 pb-3">
        <div className="grid gap-3 md:min-w-[1050px] md:grid-cols-7">
          {days.map((d) => {
            const list = viewings.filter((v) => isoDay(v.startsAt) === d).sort((a, b) => a.startsAt - b.startsAt);
            return (
              <section key={d} className={cn("inset-panel rounded-3xl p-3", d === today && "border-gold!")}>
                <h2 className="mb-2 px-1 text-sm font-semibold">{d === today ? "Today" : weekday(d)}</h2>
                {list.length ? <ul className="space-y-2">{list.map((v) => <li key={v.id}>{item(v)}</li>)}</ul> : <Empty>Free</Empty>}
              </section>
            );
          })}
        </div>
      </div>
      {adding && <ViewingModal onClose={() => setAdding(false)} />}
      {closing && (
        <Modal title={`Viewing with ${clientOf(closing)?.name}`} onClose={() => setClosing(null)}>
          <Form submitLabel="Save result" onCancel={() => setClosing(null)} onSubmit={async (v) => { await actions.closeViewing(closing.id, v.status as ViewingStatus, v.feedback); toast("Result saved"); setClosing(null); }}>
            <Field label="Result"><Select name="status"><option value="DONE">Done</option><option value="NO_SHOW">Client did not come</option><option value="CANCELLED">Cancelled</option></Select></Field>
            <Field label="What did the client say?"><Textarea name="feedback" maxLength={1000} /></Field>
          </Form>
        </Modal>
      )}
    </>
  );
}
