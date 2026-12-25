"use client";
import { useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { CalendarDays, Handshake, MessageCircle, Pencil, Plus } from "lucide-react";
import { sourceLabels, stageLabels, viewingLabels } from "@/lib/config";
import { ago, bedsLabel, cn, dateTime, day, isoDay, money, shortMoney } from "@/lib/format";
import { actions, useNow, useVisible } from "@/lib/store";
import type { Lead, LeadStage } from "@/lib/types";
import { attempt, Avatar, Badge, Button, Card, Empty, Fact, Options, PageHeader, SearchBox, Segmented, Select, TextButton, type Tone } from "@/components/ui";
import { AiCallButton } from "./ai-call";
import { FollowUpCard } from "./pipelines";
import { DealModal, LeadModal, ViewingModal } from "./forms";

export const stageTones: Record<LeadStage, Tone> = { NEW: "red", CONTACTED: "blue", VIEWING: "violet", OFFER: "gold", WON: "green", LOST: "grey" };
const columns: Record<LeadStage, string> = { NEW: "border-t-brand bg-brand-soft/60", CONTACTED: "border-t-sky bg-sky-soft/60", VIEWING: "border-t-violet bg-violet-soft/60", OFFER: "border-t-gold bg-gold-soft/60", WON: "border-t-leaf bg-leaf-soft/60", LOST: "border-t-navy/40 bg-navy/5" };
const stages = Object.keys(stageLabels) as LeadStage[];
const wish = (l: Lead) => `${bedsLabel(l.beds)} ${l.propertyType.toLowerCase()} in ${l.area}`;

function StageSelect({ lead }: { lead: Lead }) {
  return <Select aria-label="Stage" value={lead.stage} onChange={(e) => attempt(() => actions.moveLead(lead.id, e.target.value as LeadStage))} className="mt-0! min-h-9! w-auto! py-1!"><Options of={stageLabels} /></Select>;
}
function FollowUp({ date, today }: { date: string | null; today: string }) {
  if (!date) return null;
  return <span className={cn("text-xs font-semibold", date < today ? "text-red-700" : date === today ? "text-gold-dark" : "text-muted")}>{date < today ? "Overdue: " : date === today ? "Today: " : ""}follow up {day(date)}</span>;
}

export function LeadsView() {
  const { leads, clients, users } = useVisible();
  const now = useNow(), today = isoDay(now);
  const [view, setView] = useState<"board" | "list">("board");
  const [search, setSearch] = useState("");
  const [source, setSource] = useState("");
  const [adding, setAdding] = useState(false);
  const [over, setOver] = useState<LeadStage | null>(null);
  const nameOf = (id: string) => clients.find((c) => c.id === id)?.name ?? "Unknown";
  const agentOf = (id: string) => users.find((u) => u.id === id)?.name ?? "";
  const q = search.trim().toLowerCase();
  const shown = leads.filter((l) => (!source || l.source === source) && (!q || `${nameOf(l.clientId)} ${l.area} ${agentOf(l.agentId)}`.toLowerCase().includes(q)));
  return (
    <>
      <PageHeader title="Leads" subtitle={`${leads.filter((l) => l.stage !== "WON" && l.stage !== "LOST").length} open`} action={<Button variant="primary" onClick={() => setAdding(true)}><Plus size={16} /> Add lead</Button>} />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <SearchBox label="Search name, area or agent" value={search} onChange={setSearch} />
        <Select aria-label="Source" value={source} onChange={(e) => setSource(e.target.value)} className="mt-0! w-auto!"><option value="">All sources</option><Options of={sourceLabels} /></Select>
        <Segmented label="View" options={[["board", "Board"], ["list", "List"]]} value={view} onChange={setView} />
      </div>
      {view === "board" ? (
        <div className="-mx-3 flex gap-3 overflow-x-auto px-3 pb-3">
          {stages.map((stage) => {
            const column = shown.filter((l) => l.stage === stage);
            return (
              <section key={stage} aria-label={stageLabels[stage]} onDragOver={(e) => { e.preventDefault(); setOver(stage); }} onDragLeave={() => setOver(null)} onDrop={(e) => { e.preventDefault(); setOver(null); const id = e.dataTransfer.getData("text/plain"); if (leads.some((l) => l.id === id)) attempt(() => actions.moveLead(id, stage)); }}
                className={cn("flex w-64 shrink-0 flex-col rounded-3xl border border-t-4 border-navy/8 p-3", columns[stage], over === stage && "ring-2 ring-gold")}>
                <h2 className="mb-3 flex items-center justify-between px-1 text-sm font-semibold">{stageLabels[stage]}<span className="tabular-nums text-muted">{column.length}</span></h2>
                <ul className="space-y-2">
                  {column.map((l) => (
                    <li key={l.id} draggable onDragStart={(e) => e.dataTransfer.setData("text/plain", l.id)} className="cursor-grab rounded-2xl border border-navy/8 bg-silk p-3 text-sm">
                      <Link href={`/leads/${l.id}`} draggable={false} className="block font-semibold hover:text-brand">{nameOf(l.clientId)}</Link>
                      <p className="mt-0.5 text-muted">{wish(l)}</p>
                      <p className="mt-1 font-medium tabular-nums">{shortMoney(l.budget)}{l.purpose === "RENT" && " a year"}</p>
                      <p className="mt-2 flex flex-wrap items-center gap-2"><Badge>{sourceLabels[l.source]}</Badge>{l.stage === "NEW" && <span className="text-xs text-muted">waiting {ago(l.createdAt, now)}</span>}</p>
                      <div className="mt-1.5"><FollowUp date={l.followUpOn} today={today} /></div>
                      <div className="mt-2 flex items-center justify-between gap-2"><StageSelect lead={l} /><span title={agentOf(l.agentId)}><Avatar name={agentOf(l.agentId)} size="size-7" /></span></div>
                    </li>
                  ))}
                  {!column.length && <li className="py-6 text-center text-sm text-muted">None</li>}
                </ul>
              </section>
            );
          })}
        </div>
      ) : (
        <Card className="overflow-x-auto">
          {!shown.length ? <Empty>No leads found.</Empty> : (
            <table className="w-full min-w-[720px] text-start text-sm">
              <thead className="text-xs text-muted"><tr>{["Client", "Looking for", "Budget", "Source", "Agent", "Stage"].map((h) => <th key={h} className="pb-3 pe-4 text-start font-medium">{h}</th>)}</tr></thead>
              <tbody className="divide-y divide-line">
                {shown.map((l) => (
                  <tr key={l.id} className="hover:bg-gold-soft/50">
                    <td className="py-3 pe-4"><Link href={`/leads/${l.id}`} className="font-semibold hover:text-brand">{nameOf(l.clientId)}</Link><div><FollowUp date={l.followUpOn} today={today} /></div></td>
                    <td className="pe-4">{wish(l)}</td><td className="whitespace-nowrap pe-4 tabular-nums">{shortMoney(l.budget)}</td><td className="pe-4">{sourceLabels[l.source]}</td><td className="pe-4">{agentOf(l.agentId)}</td><td><StageSelect lead={l} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      )}
      {adding && <LeadModal onClose={() => setAdding(false)} />}
    </>
  );
}

export function LeadView() {
  const { id } = useParams<{ id: string }>();
  const { leads, clients, users, listings, viewings, deals } = useVisible();
  const now = useNow();
  const router = useRouter();
  const [open, setOpen] = useState<"edit" | "viewing" | "deal" | null>(null);
  const lead = leads.find((l) => l.id === id);
  const client = clients.find((c) => c.id === lead?.clientId);
  if (!lead || !client) return <Empty>This lead was not found. <Link href="/leads" className="font-semibold text-brand">Back to leads</Link></Empty>;
  const matches = listings.filter((l) => l.purpose === lead.purpose && l.status === "PUBLISHED" && l.price <= lead.budget * 1.1 && Math.abs(l.beds - lead.beds) <= 1)
    .sort((a, b) => Number(b.area === lead.area) - Number(a.area === lead.area));
  const deal = deals.find((d) => d.leadId === lead.id);
  const seen = viewings.filter((v) => v.leadId === lead.id).sort((a, b) => b.startsAt - a.startsAt);
  return (
    <>
      <PageHeader title={client.name} subtitle={wish(lead)} action={<>
        <Button onClick={() => attempt(async () => router.push(`/inbox/${await actions.openChat(client.id)}`))}><MessageCircle size={16} /> WhatsApp</Button>
        <AiCallButton clientId={client.id} name={client.name} />
        <Button onClick={() => setOpen("viewing")}><CalendarDays size={16} /> Book viewing</Button>
        {deal ? <Button variant="primary" onClick={() => router.push(`/deals/${deal.id}`)}><Handshake size={16} /> {deal.ref}</Button> : <Button variant="primary" onClick={() => setOpen("deal")}><Handshake size={16} /> Open deal</Button>}
      </>} />
      <div className="grid gap-5 lg:grid-cols-[1.1fr_1fr]">
        <Card title="Details" section="/leads" action={<TextButton onClick={() => setOpen("edit")}><Pencil size={14} className="me-1 inline" />Edit</TextButton>}>
          <div className="mb-4 flex items-center gap-3"><Badge tone={stageTones[lead.stage]}>{stageLabels[lead.stage]}</Badge><StageSelect lead={lead} /></div>
          <dl className="grid grid-cols-2 gap-4">
            <Fact label="Phone"><a href={`tel:${client.phone.replace(/\s/g, "")}`} className="hover:text-brand">{client.phone}</a></Fact>
            <Fact label="Agent">{users.find((u) => u.id === lead.agentId)?.name}</Fact>
            <Fact label={lead.purpose === "RENT" ? "Budget per year" : "Budget"}>{money(lead.budget)}</Fact>
            <Fact label="Source">{sourceLabels[lead.source]}</Fact>
            <Fact label="Came in">{dateTime(lead.createdAt)} ({ago(lead.createdAt, now)})</Fact>
            <Fact label="First reply after">{lead.firstReplyMinutes === null ? "No reply yet" : `${lead.firstReplyMinutes} min`}</Fact>
            <Fact label="Follow up">{day(lead.followUpOn)}</Fact>
            <Fact label="Client"><Link href={`/clients/${client.id}`} className="text-brand hover:underline">Open profile</Link></Fact>
          </dl>
          {lead.notes && <p className="mt-4 whitespace-pre-wrap text-sm">{lead.notes}</p>}
        </Card>
        <div className="space-y-5">
          <FollowUpCard lead={lead} />
          <Card title="Matching listings" section="/listings">
            {!matches.length ? <Empty>Nothing published fits the budget and bedrooms.</Empty> : <ul className="divide-y divide-line">{matches.slice(0, 5).map((l) => (
              <li key={l.id} className="flex items-center justify-between gap-3 py-2.5 text-sm"><Link href={`/listings/${l.id}`} className="min-w-0 hover:text-brand"><span className="block truncate font-semibold">{l.title}</span><span className="text-muted">{l.area}, {bedsLabel(l.beds)}</span></Link><span className="whitespace-nowrap tabular-nums">{shortMoney(l.price)}</span></li>
            ))}</ul>}
          </Card>
          <Card title="Viewings" section="/viewings">
            {!seen.length ? <Empty>No viewings yet.</Empty> : <ul className="divide-y divide-line">{seen.map((v) => (
              <li key={v.id} className="py-2.5 text-sm"><span className="flex justify-between gap-3"><span className="font-semibold">{dateTime(v.startsAt)}</span><Badge>{viewingLabels[v.status]}</Badge></span><span className="text-muted">{listings.find((l) => l.id === v.listingId)?.title}{v.feedback && `. ${v.feedback}`}</span></li>
            ))}</ul>}
          </Card>
        </div>
      </div>
      {open === "edit" && <LeadModal lead={lead} onClose={() => setOpen(null)} />}
      {open === "viewing" && <ViewingModal leadId={lead.id} onClose={() => setOpen(null)} />}
      {open === "deal" && <DealModal leadId={lead.id} onClose={() => setOpen(null)} onSaved={(dealId) => router.push(`/deals/${dealId}`)} />}
    </>
  );
}
