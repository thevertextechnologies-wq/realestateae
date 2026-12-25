"use client";
import { useState } from "react";
import { Plus } from "lucide-react";
import { priorityLabels, ticketKinds, ticketLabels } from "@/lib/config";
import { ago, dateTime } from "@/lib/format";
import { actions, useNow, useVisible } from "@/lib/store";
import type { Priority, Ticket, TicketKind, TicketStatus } from "@/lib/types";
import { Comments } from "@/components/comments";
import { attempt, Badge, Button, Card, Empty, Fact, Field, Form, Input, Modal, Options, PageHeader, SearchBox, Segmented, Select, Textarea, TextButton, toast, type Tone } from "@/components/ui";

const tones: Record<TicketStatus, Tone> = { OPEN: "red", WORKING: "blue", WAITING: "gold", CLOSED: "green" };
const rank: Record<Priority, number> = { HIGH: 0, MEDIUM: 1, LOW: 2 };

export function TicketsView() {
  const { tickets, users, me } = useVisible();
  const now = useNow();
  const [view, setView] = useState<"open" | "mine" | "closed">("open");
  const [search, setSearch] = useState("");
  const [openId, setOpenId] = useState("");
  const [editing, setEditing] = useState<Ticket | "new" | null>(null);
  const nameOf = (id: string | null) => users.find((u) => u.id === id)?.name ?? "Nobody yet";
  const q = search.trim().toLowerCase();
  const shown = tickets.filter((t) => (view === "closed" ? t.status === "CLOSED" : t.status !== "CLOSED" && (view === "open" || t.assigneeId === me.id)) && (!q || `#${t.number} ${t.title}`.toLowerCase().includes(q)))
    .sort((a, b) => (view === "closed" ? b.updatedAt - a.updatedAt : rank[a.priority] - rank[b.priority] || a.createdAt - b.createdAt));
  const ticket = tickets.find((t) => t.id === openId);
  return (
    <>
      <PageHeader title="Tickets" subtitle="Problems that somebody has to solve. Only the person who wrote it, who works on it, and managers can see a ticket." action={<Button variant="primary" onClick={() => setEditing("new")}><Plus size={16} /> New ticket</Button>} />
      <div className="mb-4 flex flex-wrap items-center gap-3"><SearchBox label="Search tickets" value={search} onChange={setSearch} /><Segmented label="Show" options={[["open", "Open"], ["mine", "Given to me"], ["closed", "Closed"]]} value={view} onChange={setView} /></div>
      <Card section="/tickets" className="overflow-x-auto">{!shown.length ? <Empty>No tickets here.</Empty> : <table className="w-full min-w-[640px] text-sm">
        <thead className="text-xs text-muted"><tr>{["Ticket", "About", "Priority", "State", "Works on it", "Age"].map((h) => <th key={h} className="pb-3 pe-4 text-start font-medium">{h}</th>)}</tr></thead>
        <tbody className="divide-y divide-line">{shown.map((t) => <tr key={t.id} className="hover:bg-gold-soft/50"><td className="py-3 pe-4"><button type="button" onClick={() => setOpenId(t.id)} className="text-start font-semibold hover:text-brand">#{t.number} {t.title}</button></td><td className="pe-4">{ticketKinds[t.kind]}</td><td className="pe-4"><Badge tone={t.priority === "HIGH" ? "red" : "grey"}>{priorityLabels[t.priority]}</Badge></td><td className="pe-4"><Badge tone={tones[t.status]}>{ticketLabels[t.status]}</Badge></td><td className="pe-4">{nameOf(t.assigneeId)}</td><td className="whitespace-nowrap">{ago(t.createdAt, now)}</td></tr>)}</tbody>
      </table>}</Card>
      {ticket && !editing && <Modal wide title={`#${ticket.number} ${ticket.title}`} onClose={() => setOpenId("")}>
        <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3"><Fact label="Written by">{nameOf(ticket.createdById)}</Fact><Fact label="Works on it">{nameOf(ticket.assigneeId)}</Fact><Fact label="Since">{dateTime(ticket.createdAt)}</Fact><Fact label="About">{ticketKinds[ticket.kind]}</Fact><Fact label="Priority">{priorityLabels[ticket.priority]}</Fact>{ticket.closedAt && <Fact label="Closed">{dateTime(ticket.closedAt)}</Fact>}</dl>
        {ticket.details && <p dir="auto" className="mt-4 whitespace-pre-wrap text-sm">{ticket.details}</p>}
        <div className="mt-4 flex flex-wrap items-end gap-4"><Field label="State"><Select value={ticket.status} onChange={(e) => attempt(() => actions.setTicketStatus(ticket.id, e.target.value as TicketStatus), "Saved")}><Options of={ticketLabels} /></Select></Field><TextButton onClick={() => setEditing(ticket)}>Edit</TextButton></div>
        <Comments kind="ticket" id={ticket.id} version={ticket.comments} onSend={(text) => actions.commentTicket(ticket.id, text)} />
      </Modal>}
      {editing && <TicketModal ticket={editing === "new" ? undefined : editing} onClose={() => setEditing(null)} />}
    </>
  );
}
function TicketModal({ ticket, onClose }: { ticket?: Ticket; onClose: () => void }) {
  const { users } = useVisible();
  return (
    <Modal title={ticket ? `Edit #${ticket.number}` : "New ticket"} onClose={onClose}>
      <Form submitLabel="Save ticket" onCancel={onClose} onSubmit={async (v) => { await actions.saveTicket({ id: ticket?.id, title: v.title, details: v.details, kind: v.kind as TicketKind, priority: v.priority as Priority, assigneeId: v.assigneeId || null }); toast("Ticket saved"); onClose(); }}>
        <Field label="What is the problem?"><Input name="title" required minLength={3} maxLength={150} defaultValue={ticket?.title} /></Field>
        <div className="grid gap-4 sm:grid-cols-3"><Field label="About"><Select name="kind" defaultValue={ticket?.kind}><Options of={ticketKinds} /></Select></Field><Field label="Priority"><Select name="priority" defaultValue={ticket?.priority ?? "MEDIUM"}><Options of={priorityLabels} /></Select></Field>
          <Field label="Who works on it"><Select name="assigneeId" defaultValue={ticket?.assigneeId ?? ""}><option value="">Nobody yet</option>{users.filter((u) => u.active || u.id === ticket?.assigneeId).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</Select></Field></div>
        <Field label="Details"><Textarea name="details" rows={5} maxLength={4000} defaultValue={ticket?.details} /></Field>
      </Form>
    </Modal>
  );
}
