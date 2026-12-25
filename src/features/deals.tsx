"use client";
import { useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { Check, Plus } from "lucide-react";
import { canOpen, dealStages, DLD_FEE_PERCENT, isManager, VAT_PERCENT } from "@/lib/config";
import { cn, day, isoDay, money, percent, shortMoney } from "@/lib/format";
import { actions, useNow, useVisible } from "@/lib/store";
import type { Deal, DealStage } from "@/lib/types";
import { attempt, Badge, Button, Card, Checkbox, Empty, Fact, Field, Form, Input, Modal, PageHeader, TextButton, toast } from "@/components/ui";
import { DealModal } from "./forms";

const order = Object.keys(dealStages) as DealStage[];
export const commission = (d: Deal) => {
  const total = (d.price * d.commissionPercent) / 100;
  const agent = (total * d.agentSharePercent) / 100;
  return { total, agent, company: total - agent, vat: (total * VAT_PERCENT) / 100 };
};

export function DealsView() {
  const { deals, leads, everyone: clients, listings, users, me } = useVisible();
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const open = deals.filter((d) => d.stage !== "COMPLETED");
  const due = deals.filter((d) => d.stage === "COMPLETED" && !d.commissionReceived);
  const sum = (rows: Deal[]) => rows.reduce((n, d) => n + commission(d).total, 0);
  return (
    <>
      <PageHeader title="Deals" subtitle={`${open.length} open`} action={canOpen(me.role, "/leads") && <Button variant="primary" onClick={() => setAdding(true)}><Plus size={16} /> Open deal</Button>} />
      <dl className="mb-5 grid gap-4 sm:grid-cols-3">
        {[["Value of open deals", open.reduce((n, d) => n + d.price, 0)], ["Commission in open deals", sum(open)], ["Commission to collect", sum(due)]].map(([label, value], i) => (
          <div key={label} className={cn("rounded-3xl border border-t-4 border-navy/8 p-5", ["border-t-sky bg-sky-soft", "border-t-leaf bg-leaf-soft", "border-t-gold bg-gold-soft"][i])}><dt className="text-sm text-muted">{label}</dt><dd className="mt-1 text-2xl font-bold">{shortMoney(Number(value))}</dd></div>
        ))}
      </dl>
      <Card>
        {!deals.length ? <Empty>No deals yet.</Empty> : <ul className="divide-y divide-line">{deals.map((d) => (
          <li key={d.id}><Link href={`/deals/${d.id}`} className="-mx-2 grid items-center gap-x-4 gap-y-1 rounded-2xl px-2 py-3 text-sm hover:bg-gold-soft/60 sm:grid-cols-[1.4fr_1fr_auto_auto]">
            <span className="min-w-0"><span className="block truncate font-semibold">{d.ref} {clients.find((c) => c.id === leads.find((l) => l.id === d.leadId)?.clientId)?.name}</span><span className="block truncate text-muted">{listings.find((l) => l.id === d.listingId)?.title}</span></span>
            <span className="text-muted">{users.find((u) => u.id === d.agentId)?.name}</span>
            <span className="tabular-nums">{money(d.price)}</span><Badge tone={d.stage === "COMPLETED" ? "green" : "gold"}>{dealStages[d.stage][d.purpose]}</Badge>
          </Link></li>
        ))}</ul>}
      </Card>
      {adding && <DealModal onClose={() => setAdding(false)} onSaved={(id) => router.push(`/deals/${id}`)} />}
    </>
  );
}

export function DealView() {
  const { id } = useParams<{ id: string }>();
  const { deals, leads, everyone: clients, listings, users, me, company } = useVisible();
  const today = isoDay(useNow());
  const [adding, setAdding] = useState(false);
  const deal = deals.find((d) => d.id === id);
  if (!deal) return <Empty>This deal was not found. <Link href="/deals" className="font-semibold text-brand">Back to deals</Link></Empty>;
  const client = clients.find((c) => c.id === leads.find((l) => l.id === deal.leadId)?.clientId);
  const listing = listings.find((l) => l.id === deal.listingId);
  const split = commission(deal), step = order.indexOf(deal.stage), next = order[step + 1];
  const ready = deal.documents.filter((d) => d.done).length;
  const planned = deal.instalments.reduce((n, i) => n + i.percent, 0);
  const done = deal.stage === "COMPLETED";
  return (
    <>
      <PageHeader title={`${deal.ref} ${client?.name ?? ""}`} subtitle={listing?.title} action={next && <Button variant="primary" onClick={() => attempt(() => actions.moveDeal(id, next), `Moved to ${dealStages[next][deal.purpose]}`)}>Move to {dealStages[next][deal.purpose]}</Button>} />
      <ol className="mb-5 grid gap-2 sm:grid-cols-5">
        {order.map((s, i) => (
          <li key={s}><button type="button" disabled={i >= step || done} aria-current={i === step ? "step" : undefined} title={i < step && !done ? "Go back to this step" : undefined} onClick={() => attempt(() => actions.moveDeal(id, s))} className={cn("flex min-h-11 w-full items-center gap-2 rounded-2xl px-3 text-sm font-semibold", i < step || done ? "bg-leaf-soft text-leaf-dark" : i === step ? "bg-navy text-silk" : "inset-panel text-muted")}>
            {i < step || done ? <Check size={15} /> : <span className="tabular-nums">{i + 1}</span>}{dealStages[s][deal.purpose]}
          </button></li>
        ))}
      </ol>
      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="Money" section="/deals">
          <dl className="grid grid-cols-2 gap-4">
            <Fact label={deal.purpose === "RENT" ? "Rent per year" : "Price"}>{money(deal.price)}</Fact><Fact label={`Commission (${deal.commissionPercent}%)`}>{money(split.total)}</Fact>
            <Fact label={`Agent (${deal.agentSharePercent}%)`}>{money(split.agent)}</Fact><Fact label="Company">{money(split.company)}</Fact>
            <Fact label={`VAT on commission (${VAT_PERCENT}%)`}>{company.trn ? money(split.vat) : "Not VAT-registered"}</Fact>
            {deal.purpose === "SALE" && <Fact label={`DLD fee (${DLD_FEE_PERCENT}%)`}>{money((deal.price * DLD_FEE_PERCENT) / 100)}</Fact>}
          </dl>
          <div className="mt-4 border-t border-line pt-3">{isManager(me) || me.role === "ACCOUNTANT" ? <Checkbox checked={deal.commissionReceived} onChange={(e) => attempt(() => actions.setCommissionReceived(id, e.target.checked))} label="Commission received" /> : <p className="text-sm text-muted">{deal.commissionReceived ? "Commission received" : "Commission not received yet"}</p>}</div>
        </Card>
        <Card title="Documents" section="/tasks" action={<span className="text-sm text-muted">{ready} of {deal.documents.length}</span>}>
          <div role="progressbar" aria-label="Documents ready" aria-valuenow={percent(ready, deal.documents.length)} className="mb-3 h-2 overflow-hidden rounded-full bg-navy/8"><div className="h-full rounded-full bg-leaf" style={{ width: `${percent(ready, deal.documents.length)}%` }} /></div>
          {deal.documents.map((d) => <Checkbox key={d.name} checked={d.done} disabled={done} onChange={(e) => attempt(() => actions.setDocument(id, d.name, e.target.checked))} label={d.name} />)}
        </Card>
        {listing?.offPlan && (
          <Card title="Payment plan" section="/viewings" action={planned < 100 && !done && <TextButton onClick={() => setAdding(true)}>Add payment</TextButton>}>
            {!deal.instalments.length ? <Empty>No payments planned yet.</Empty> : <ul className="divide-y divide-line">{deal.instalments.map((i) => (
              <li key={i.id} className="flex items-center gap-3 py-2 text-sm"><input type="checkbox" aria-label={`${i.label} paid`} checked={i.paid} onChange={(e) => attempt(() => actions.setInstalmentPaid(id, i.id, e.target.checked))} className="size-4 accent-brand" /><span className="min-w-0 flex-1"><span className="block font-semibold">{i.label}, {i.percent}%</span><span className={cn(!i.paid && i.dueOn < today ? "font-semibold text-red-700" : "text-muted")}>{!i.paid && i.dueOn < today ? "Overdue: " : ""}{day(i.dueOn)}</span></span><span className="tabular-nums">{money((deal.price * i.percent) / 100)}</span></li>
            ))}</ul>}
            {deal.instalments.length > 0 && planned < 100 && <p className="mt-3 text-sm text-gold-dark">{100 - planned}% is not planned yet.</p>}
          </Card>
        )}
        <Card title="Who and what" section="/clients"><dl className="grid grid-cols-2 gap-4">
          <Fact label="Client">{client && canOpen(me.role, "/clients") ? <Link href={`/clients/${client.id}`} className="text-brand hover:underline">{client.name}</Link> : client?.name}</Fact><Fact label="Agent">{users.find((u) => u.id === deal.agentId)?.name}</Fact>
          <Fact label="Property">{listing && canOpen(me.role, "/listings") ? <Link href={`/listings/${listing.id}`} className="text-brand hover:underline">{listing.ref}</Link> : listing?.ref}</Fact><Fact label="Completed on">{day(deal.closedOn)}</Fact>
        </dl></Card>
      </div>
      {adding && <Modal title="Add payment" onClose={() => setAdding(false)}><Form submitLabel="Add payment" onCancel={() => setAdding(false)} onSubmit={async (v) => { await actions.addInstalment(id, { label: v.label, percent: Number(v.percent), dueOn: v.dueOn }); toast("Payment added"); setAdding(false); }}>
        <Field label="What for"><Input name="label" required maxLength={80} placeholder="e.g. On handover" /></Field>
        <div className="grid gap-4 sm:grid-cols-2"><Field label="Share of the price (%)"><Input name="percent" type="number" min={0.1} max={100 - planned} step="any" required /></Field><Field label="Due on"><Input name="dueOn" type="date" required /></Field></div>
      </Form></Modal>}
    </>
  );
}
