"use client";
import { useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { AlertTriangle, Building2, Pencil, Plus } from "lucide-react";
import { listingLabels, portalSources, seesAllRecords, sourceLabels } from "@/lib/config";
import { bedsLabel, cn, day, daysBetween, isoDay, money, shortMoney } from "@/lib/format";
import { permitState } from "@/lib/permit";
import { actions, useNow, useVisible } from "@/lib/store";
import type { Listing, ListingStatus, Source } from "@/lib/types";
import { Alert, attempt, Badge, Button, Card, Checkbox, Empty, Fact, Form, Modal, Options, PageHeader, SearchBox, Select, TextButton, toast, type Tone } from "@/components/ui";
import { ListingModal } from "./forms";

const statusEdges: Record<ListingStatus, string> = { DRAFT: "border-t-navy/30", PUBLISHED: "border-t-leaf", RESERVED: "border-t-gold", CLOSED: "border-t-navy" };
const statusTones: Record<ListingStatus, Tone> = { DRAFT: "grey", PUBLISHED: "green", RESERVED: "gold", CLOSED: "dark" };

export function PermitBadge({ listing, today, warnDays }: { listing: Listing; today: string; warnDays: number }) {
  const state = permitState(listing, today, warnDays);
  if (state === "VALID") return <Badge tone="green">Permit valid</Badge>;
  const text = state === "MISSING" ? "No permit" : state === "EXPIRED" ? "Permit expired" : `Permit ends in ${daysBetween(today, listing.permitExpiry)} days`;
  return <Badge tone={state === "EXPIRING" ? "gold" : "red"}><AlertTriangle size={12} aria-hidden /> {text}</Badge>;
}

export function ListingsView() {
  const { listings, users, company } = useVisible();
  const today = isoDay(useNow());
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [purpose, setPurpose] = useState("");
  const [adding, setAdding] = useState(false);
  const q = search.trim().toLowerCase();
  const shown = listings.filter((l) => (!status || l.status === status) && (!purpose || l.purpose === purpose) && (!q || `${l.ref} ${l.title} ${l.area} ${l.building}`.toLowerCase().includes(q)));
  const overdue = listings.filter((l) => l.status === "PUBLISHED" && permitState(l, today, 0) === "EXPIRED");
  return (
    <>
      <PageHeader title="Listings" subtitle={`${listings.filter((l) => l.status === "PUBLISHED").length} published`} action={<Button variant="primary" onClick={() => setAdding(true)}><Plus size={16} /> Add listing</Button>} />
      {overdue.length > 0 && <div className="mb-4"><Alert>{overdue.map((l) => l.ref).join(", ")}: the permit expired while the advert is online. Renew it or take the advert down.</Alert></div>}
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <SearchBox label="Search reference, title or area" value={search} onChange={setSearch} />
        <Select aria-label="Purpose" value={purpose} onChange={(e) => setPurpose(e.target.value)} className="mt-0! w-auto!"><option value="">Sale and rent</option><option value="SALE">Sale</option><option value="RENT">Rent</option></Select>
        <Select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)} className="mt-0! w-auto!"><option value="">Any status</option><Options of={listingLabels} /></Select>
      </div>
      {!shown.length ? <Card><Empty>No listings found.</Empty></Card> : (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {shown.map((l) => (
            <li key={l.id}>
              <Link href={`/listings/${l.id}`} className={cn("glass flex h-full flex-col rounded-3xl border-t-4 p-5 text-sm transition hover:shadow-lg", statusEdges[l.status])}>
                <span className="flex items-center justify-between gap-2"><span className="text-muted">{l.ref}</span><Badge tone={statusTones[l.status]}>{listingLabels[l.status]}</Badge></span>
                <span className="mt-2 text-base font-semibold leading-snug">{l.title}</span>
                <span className="mt-0.5 text-muted">{l.building}, {l.area}</span>
                <span className="mt-3 text-lg font-bold tabular-nums">{shortMoney(l.price)}{l.purpose === "RENT" && <span className="text-sm font-normal text-muted"> a year</span>}</span>
                <span className="mt-1 text-muted">{bedsLabel(l.beds)}, {l.baths} bath, {l.sizeSqft.toLocaleString("en-US")} sq ft</span>
                <span className="mt-auto flex flex-wrap items-center gap-2 pt-4"><PermitBadge listing={l} today={today} warnDays={company.permitWarningDays} />{l.offPlan && <Badge tone="blue">Off-plan</Badge>}<span className="ms-auto text-xs text-muted">{users.find((u) => u.id === l.agentId)?.name}</span></span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {adding && <ListingModal onClose={() => setAdding(false)} onSaved={(id) => router.push(`/listings/${id}`)} />}
    </>
  );
}

export function ListingView() {
  const { id } = useParams<{ id: string }>();
  const { listings, users, company, clients, leads, me } = useVisible();
  const today = isoDay(useNow());
  const [open, setOpen] = useState<"edit" | "publish" | null>(null);
  const listing = listings.find((l) => l.id === id);
  if (!listing) return <Empty>This listing was not found. <Link href="/listings" className="font-semibold text-brand">Back to listings</Link></Empty>;
  const permit = permitState(listing, today, company.permitWarningDays);
  const mine = seesAllRecords(me) || listing.agentId === me.id;
  const agent = users.find((u) => u.id === listing.agentId);
  const owner = clients.find((c) => c.id === listing.ownerId);
  const interested = leads.filter((l) => l.listingId === id);
  const blocked = permit === "MISSING" || permit === "EXPIRED";
  return (
    <>
      <PageHeader title={listing.title} subtitle={`${listing.ref}, ${listing.building}, ${listing.area}`} action={mine && <>
        {listing.status === "PUBLISHED" && <><Button onClick={() => attempt(() => actions.setListingStatus(id, "RESERVED"), "Marked as reserved")}>Reserve</Button><Button variant="danger" onClick={() => attempt(() => actions.setListingStatus(id, "DRAFT"), "Taken offline")}>Take offline</Button></>}
        {listing.status !== "CLOSED" && <Button variant="primary" disabled={blocked} title={blocked ? "A valid permit is needed first" : undefined} onClick={() => setOpen("publish")}>{listing.status === "PUBLISHED" ? "Change portals" : "Publish"}</Button>}
      </>} />
      {blocked && listing.status !== "CLOSED" && <div className="mb-5"><Alert>{permit === "MISSING" ? "This property has no Trakheesi permit yet, so it cannot be advertised." : `The Trakheesi permit expired on ${day(listing.permitExpiry)}. Renew it before advertising.`}</Alert></div>}
      <div className="grid gap-5 lg:grid-cols-[1.3fr_1fr]">
        <Card title="Property" section="/listings" action={mine && <TextButton onClick={() => setOpen("edit")}><Pencil size={14} className="me-1 inline" />Edit</TextButton>}>
          <div className="mb-5 grid h-44 place-items-center rounded-2xl bg-navy/5 text-sm text-muted"><span className="text-center"><Building2 size={30} aria-hidden className="mx-auto mb-2 text-gold-dark" />Photos come with file storage</span></div>
          <p className="mb-4 text-2xl font-bold tabular-nums">{money(listing.price)}{listing.purpose === "RENT" && <span className="text-base font-normal text-muted"> a year</span>}</p>
          <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3">
            <Fact label="Type">{listing.propertyType}</Fact><Fact label="Bedrooms">{bedsLabel(listing.beds)}</Fact><Fact label="Bathrooms">{listing.baths}</Fact>
            <Fact label="Size">{listing.sizeSqft.toLocaleString("en-US")} sq ft</Fact><Fact label="Price per sq ft">{money(listing.price / listing.sizeSqft)}</Fact>{listing.offPlan && <Fact label="Handover">{day(listing.handover)}</Fact>}
          </dl>
          {listing.description && <p className="mt-5 whitespace-pre-wrap text-sm leading-relaxed">{listing.description}</p>}
        </Card>
        <div className="space-y-5">
          <Card title="Advertising" action={<Badge tone={statusTones[listing.status]}>{listingLabels[listing.status]}</Badge>}>
            <dl className="grid grid-cols-2 gap-4">
              <Fact label="Trakheesi permit">{listing.permitNumber || "Not added"}</Fact><Fact label="Expires">{day(listing.permitExpiry || null)}</Fact>
              <Fact label="Online on">{listing.portals.map((p) => sourceLabels[p]).join(", ") || "Nowhere"}</Fact><Fact label="State"><PermitBadge listing={listing} today={today} warnDays={company.permitWarningDays} /></Fact>
            </dl>
          </Card>
          <Card title="People" section="/clients"><dl className="grid grid-cols-2 gap-4"><Fact label="Agent">{agent?.name}{agent?.brn && <span className="block text-xs font-normal text-muted">BRN {agent.brn}</span>}</Fact><Fact label="Owner">{owner ? <Link href={`/clients/${owner.id}`} className="text-brand hover:underline">{owner.name}</Link> : listing.ownerId ? "Another agent's client" : "Not set"}</Fact></dl></Card>
          {me.role !== "COORDINATOR" && <Card title="Interested leads" section="/leads">{!interested.length ? <Empty>Nobody yet.</Empty> : <ul className="divide-y divide-line">{interested.map((l) => <li key={l.id}><Link href={`/leads/${l.id}`} className="flex justify-between py-2.5 text-sm hover:text-brand"><span className="font-semibold">{clients.find((c) => c.id === l.clientId)?.name}</span><span className="tabular-nums text-muted">{shortMoney(l.budget)}</span></Link></li>)}</ul>}</Card>}
        </div>
      </div>
      {open === "edit" && <ListingModal listing={listing} onClose={() => setOpen(null)} />}
      {open === "publish" && (
        <Modal title="Publish listing" onClose={() => setOpen(null)}>
          <Form submitLabel="Publish" onCancel={() => setOpen(null)} onSubmit={async (v) => { await actions.publishListing(id, portalSources.filter((p) => v[p] === "on") as Source[]); toast("Marked as published"); setOpen(null); }}>
            <div>{portalSources.map((p) => <Checkbox key={p} name={p} defaultChecked={listing.portals.includes(p)} label={sourceLabels[p]} />)}</div>
            <Alert tone="gold">The portals are not connected yet. For now this only marks where the advert is; post it on the portal yourself.</Alert>
          </Form>
        </Modal>
      )}
    </>
  );
}
