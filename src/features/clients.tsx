"use client";
import { useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { MessageCircle, Pencil, Phone, Plus, Target } from "lucide-react";
import { canOpen, clientKinds, stageLabels } from "@/lib/config";
import { callLength, dateTime, shortMoney } from "@/lib/format";
import { actions, useVisible } from "@/lib/store";
import type { ClientKind } from "@/lib/types";
import { attempt, Avatar, Badge, Button, buttonClass, Card, Empty, Fact, Options, PageHeader, SearchBox, Select, TextButton, type Tone } from "@/components/ui";
import { ClientModal, LeadModal } from "./forms";
import { stageTones } from "./leads";

const kindTones: Record<ClientKind, Tone> = { BUYER: "red", TENANT: "blue", OWNER: "gold", INVESTOR: "violet" };

export function ClientsView() {
  const { clients, users } = useVisible();
  const [search, setSearch] = useState("");
  const [kind, setKind] = useState("");
  const [adding, setAdding] = useState(false);
  const q = search.trim().toLowerCase(), number = q.replace(/\D/g, "");
  const shown = clients.filter((c) => (!kind || c.kind === kind) && (!q || `${c.name} ${c.email}`.toLowerCase().includes(q) || (number && c.phone.replace(/\D/g, "").includes(number))));
  return (
    <>
      <PageHeader title="Clients" subtitle={`${clients.length} in total`} action={<Button variant="primary" onClick={() => setAdding(true)}><Plus size={16} /> Add client</Button>} />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <SearchBox label="Search name, phone or email" value={search} onChange={setSearch} />
        <Select aria-label="Type" value={kind} onChange={(e) => setKind(e.target.value)} className="mt-0! w-auto!"><option value="">All types</option><Options of={clientKinds} /></Select>
      </div>
      <Card>
        {!shown.length ? <Empty>No clients found.</Empty> : (
          <ul className="divide-y divide-line">
            {shown.map((c) => (
              <li key={c.id}>
                <Link href={`/clients/${c.id}`} className="-mx-2 flex items-center gap-3 rounded-2xl px-2 py-3 text-sm hover:bg-gold-soft/60">
                  <Avatar name={c.name} /><span className="min-w-0 flex-1"><span className="block truncate font-semibold">{c.name}</span><span className="block truncate text-muted">{c.phone}</span></span>
                  <span className="text-muted max-md:hidden">{users.find((u) => u.id === c.agentId)?.name}</span><Badge tone={kindTones[c.kind]}>{clientKinds[c.kind]}</Badge>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
      {adding && <ClientModal onClose={() => setAdding(false)} />}
    </>
  );
}

export function ClientView() {
  const { id } = useParams<{ id: string }>();
  const { clients, users, leads, listings, calls, me } = useVisible();
  const router = useRouter();
  const [open, setOpen] = useState<"edit" | "lead" | null>(null);
  const client = clients.find((c) => c.id === id);
  if (!client) return <Empty>This client was not found. <Link href="/clients" className="font-semibold text-brand">Back to clients</Link></Empty>;
  const theirLeads = leads.filter((l) => l.clientId === id), owned = listings.filter((l) => l.ownerId === id), theirCalls = calls.filter((c) => c.clientId === id);
  const mayLeads = canOpen(me.role, "/leads");
  return (
    <>
      <PageHeader title={client.name} subtitle={clientKinds[client.kind]} action={<>
        <a href={`tel:${client.phone.replace(/\s/g, "")}`} className={buttonClass()}><Phone size={16} /> Call</a>
        <Button onClick={() => attempt(async () => router.push(`/inbox/${await actions.openChat(client.id)}`))}><MessageCircle size={16} /> WhatsApp</Button>
        {mayLeads && <Button variant="primary" onClick={() => setOpen("lead")}><Target size={16} /> Add lead</Button>}
      </>} />
      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="Profile" section="/clients" action={<TextButton onClick={() => setOpen("edit")}><Pencil size={14} className="me-1 inline" />Edit</TextButton>}>
          <dl className="grid grid-cols-2 gap-4">
            <Fact label="Phone">{client.phone}</Fact><Fact label="Email">{client.email || "–"}</Fact>
            <Fact label="Nationality">{client.nationality || "–"}</Fact><Fact label="Language">{client.language}</Fact>
            <Fact label="Agent">{users.find((u) => u.id === client.agentId)?.name}</Fact><Fact label="WhatsApp permission">{client.optIn ? "Given" : "Not given"}</Fact>{client.noFollowUps && <Fact label="AI follow-ups">Not wanted</Fact>}
          </dl>
          {client.notes && <p className="mt-4 whitespace-pre-wrap text-sm">{client.notes}</p>}
        </Card>
        {mayLeads && <Card title="Leads" section="/leads">{!theirLeads.length ? <Empty>No leads yet.</Empty> : <ul className="divide-y divide-line">{theirLeads.map((l) => (
          <li key={l.id}><Link href={`/leads/${l.id}`} className="flex items-center justify-between gap-3 py-2.5 text-sm hover:text-brand"><span><span className="block font-semibold">{l.area}</span><span className="text-muted">{shortMoney(l.budget)}</span></span><Badge tone={stageTones[l.stage]}>{stageLabels[l.stage]}</Badge></Link></li>
        ))}</ul>}</Card>}
        {owned.length > 0 && <Card title="Properties they own" section="/listings"><ul className="divide-y divide-line">{owned.map((l) => <li key={l.id}><Link href={`/listings/${l.id}`} className="flex justify-between gap-3 py-2.5 text-sm hover:text-brand"><span className="font-semibold">{l.title}</span><span className="whitespace-nowrap tabular-nums">{shortMoney(l.price)}</span></Link></li>)}</ul></Card>}
        <Card title="Calls" section="/calls">{!theirCalls.length ? <Empty>No calls yet.</Empty> : <ul className="divide-y divide-line">{theirCalls.map((c) => <li key={c.id} className="py-2.5 text-sm"><span className="flex justify-between gap-3"><span className="font-semibold">{dateTime(c.at)}</span><span className="text-muted">{c.outcome === "ANSWERED" ? callLength(c.seconds) : "Missed"}</span></span>{c.summary && <span className="text-muted">{c.summary}</span>}</li>)}</ul>}</Card>
      </div>
      {open === "edit" && <ClientModal client={client} onClose={() => setOpen(null)} />}
      {open === "lead" && <LeadModal clientId={client.id} onClose={() => setOpen(null)} />}
    </>
  );
}
