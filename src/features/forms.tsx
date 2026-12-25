"use client";
import { useState } from "react";
import { areas, clientKinds, isManager, languages, priorityLabels, propertyTypes, roleHelp, roleLabels, seesAllRecords, sourceLabels, taskLabels } from "@/lib/config";
import { isoDay, money } from "@/lib/format";
import { actions, useNow, useVisible } from "@/lib/store";
import type { Client, ClientKind, Lead, Listing, Priority, Purpose, Role, Source, Task, TaskStatus, User } from "@/lib/types";
import { PasswordInput } from "@/components/password";
import { Alert, Checkbox, Field, Form, Input, Modal, Options, Select, Textarea, toast } from "@/components/ui";

type Close = { onClose: () => void };
const grid = "grid gap-4 sm:grid-cols-2";
const purposes = { SALE: "Buy / sell", RENT: "Rent" };

function AgentSelect({ value, name = "agentId", label = "Agent" }: { value?: string; name?: string; label?: string }) {
  const { users, me } = useVisible();
  if (!seesAllRecords(me)) return <input type="hidden" name={name} value={me.id} />;
  return <Field label={label}><Select name={name} defaultValue={value ?? me.id}>{users.filter((u) => u.active || u.id === value).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</Select></Field>;
}
const Areas = () => <datalist id="areas">{areas.map((a) => <option key={a} value={a} />)}</datalist>;

export function ClientModal({ client, onClose }: Close & { client?: Client }) {
  return (
    <Modal title={client ? "Edit client" : "Add client"} onClose={onClose}>
      <Form submitLabel="Save client" onCancel={onClose} onSubmit={async (v) => {
        await actions.saveClient({ name: v.name, phone: v.phone, email: v.email, kind: v.kind as ClientKind, nationality: v.nationality, language: v.language, agentId: v.agentId, notes: v.notes, optIn: v.optIn === "on", noFollowUps: v.noFollowUps === "on" }, client?.id);
        toast("Client saved");
        onClose();
      }}>
        <div className={grid}>
          <Field label="Name"><Input name="name" required minLength={2} maxLength={100} defaultValue={client?.name} /></Field>
          <Field label="Phone (WhatsApp)"><Input name="phone" type="tel" required maxLength={30} placeholder="+971 50 123 4567" defaultValue={client?.phone} /></Field>
          <Field label="Email"><Input name="email" type="email" maxLength={150} defaultValue={client?.email} /></Field>
          <Field label="Type"><Select name="kind" defaultValue={client?.kind}><Options of={clientKinds} /></Select></Field>
          <Field label="Nationality"><Input name="nationality" maxLength={60} defaultValue={client?.nationality} /></Field>
          <Field label="Language"><Select name="language" defaultValue={client?.language ?? "English"}>{languages.map((l) => <option key={l}>{l}</option>)}</Select></Field>
          <AgentSelect value={client?.agentId} />
        </div>
        <Field label="Notes" hint="Only the team sees this"><Textarea name="notes" maxLength={2000} defaultValue={client?.notes} /></Field>
        <Checkbox name="optIn" defaultChecked={client?.optIn} label="The client agreed to receive WhatsApp messages from us" />
        <Checkbox name="noFollowUps" defaultChecked={client?.noFollowUps} label="The client does not want automatic follow-ups" />
      </Form>
    </Modal>
  );
}

export function LeadModal({ lead, clientId, onClose }: Close & { lead?: Lead; clientId?: string }) {
  const { clients, listings } = useVisible();
  const [chosen, setChosen] = useState(lead?.clientId ?? clientId ?? "new");
  const isNew = chosen === "new";
  return (
    <Modal title={lead ? "Edit lead" : "Add lead"} onClose={onClose} wide>
      <Form submitLabel="Save lead" onCancel={onClose} onSubmit={async (v) => {
        await actions.saveLead({ id: lead?.id, ...(isNew ? { newClient: { name: v.name, phone: v.phone, optIn: v.optIn === "on" } } : { clientId: chosen }), agentId: v.agentId, source: v.source as Source, purpose: v.purpose as Purpose, area: v.area, propertyType: v.propertyType, beds: Number(v.beds), budget: Number(v.budget), listingId: v.listingId || null, followUpOn: v.followUpOn || null, notes: v.notes });
        toast("Lead saved");
        onClose();
      }}>
        <div className={grid}>
          <Field label="Client"><Select value={chosen} onChange={(e) => setChosen(e.target.value)} disabled={!!lead || !!clientId}><option value="new">New client…</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}, {c.phone}</option>)}</Select></Field>
          <AgentSelect value={lead?.agentId} />
          {isNew && <><Field label="Client name"><Input name="name" required minLength={2} maxLength={100} /></Field><Field label="Client phone (WhatsApp)"><Input name="phone" type="tel" required placeholder="+971 50 123 4567" /></Field></>}
          <Field label="Where the lead came from"><Select name="source" defaultValue={lead?.source}><Options of={sourceLabels} /></Select></Field>
          <Field label="Looking to"><Select name="purpose" defaultValue={lead?.purpose}><Options of={purposes} /></Select></Field>
          <Field label="Area"><Input name="area" list="areas" required maxLength={80} defaultValue={lead?.area} /></Field>
          <Field label="Property type"><Select name="propertyType" defaultValue={lead?.propertyType}>{propertyTypes.map((p) => <option key={p}>{p}</option>)}</Select></Field>
          <Field label="Bedrooms" hint="0 for a studio"><Input name="beds" type="number" min={0} max={20} required defaultValue={lead?.beds ?? 1} /></Field>
          <Field label="Budget (AED)" hint="Per year for rent"><Input name="budget" type="number" min={0} step={1} required defaultValue={lead?.budget} /></Field>
          <Field label="Interested in"><Select name="listingId" defaultValue={lead?.listingId ?? ""}><option value="">No specific property</option>{listings.map((l) => <option key={l.id} value={l.id}>{l.ref} {l.title}</option>)}</Select></Field>
          <Field label="Follow up on"><Input name="followUpOn" type="date" defaultValue={lead?.followUpOn ?? ""} /></Field>
        </div>
        <Areas />
        <Field label="Notes"><Textarea name="notes" maxLength={2000} defaultValue={lead?.notes} /></Field>
        {isNew && <Checkbox name="optIn" label="The client agreed to receive WhatsApp messages from us" />}
      </Form>
    </Modal>
  );
}

export function ListingModal({ listing, onClose, onSaved }: Close & { listing?: Listing; onSaved?: (id: string) => void }) {
  const { clients } = useVisible();
  const [offPlan, setOffPlan] = useState(listing?.offPlan ?? false);
  const [purpose, setPurpose] = useState<Purpose>(listing?.purpose ?? "SALE");
  const isOffPlan = offPlan && purpose === "SALE";
  return (
    <Modal title={listing ? `Edit ${listing.ref}` : "Add listing"} onClose={onClose} wide>
      <Form submitLabel="Save listing" onCancel={onClose} onSubmit={async (v) => {
        const id = await actions.saveListing({
          id: listing?.id,
          title: v.title, purpose, propertyType: v.propertyType, area: v.area, building: v.building, beds: Number(v.beds), baths: Number(v.baths), sizeSqft: Number(v.sizeSqft), price: Number(v.price), offPlan: isOffPlan, handover: isOffPlan ? v.handover : "",
          permitNumber: v.permitNumber, permitExpiry: v.permitExpiry, agentId: v.agentId, ownerId: v.ownerId || null, description: v.description,
        });
        toast("Listing saved");
        onClose();
        if (id) onSaved?.(id);
      }}>
        <Field label="Title"><Input name="title" required minLength={5} maxLength={120} defaultValue={listing?.title} /></Field>
        <div className={grid}>
          <Field label="For"><Select value={purpose} onChange={(e) => setPurpose(e.target.value as Purpose)}><option value="SALE">Sale</option><option value="RENT">Rent</option></Select></Field>
          <Field label="Property type"><Select name="propertyType" defaultValue={listing?.propertyType}>{propertyTypes.map((p) => <option key={p}>{p}</option>)}</Select></Field>
          <Field label="Area"><Input name="area" list="areas" required maxLength={80} defaultValue={listing?.area} /></Field>
          <Field label="Building or community"><Input name="building" required maxLength={100} defaultValue={listing?.building} /></Field>
          <Field label="Bedrooms" hint="0 for a studio"><Input name="beds" type="number" min={0} max={20} required defaultValue={listing?.beds ?? 1} /></Field>
          <Field label="Bathrooms"><Input name="baths" type="number" min={0} max={20} required defaultValue={listing?.baths ?? 1} /></Field>
          <Field label="Size (sq ft)"><Input name="sizeSqft" type="number" min={1} required defaultValue={listing?.sizeSqft} /></Field>
          <Field label={purpose === "RENT" ? "Rent per year (AED)" : "Price (AED)"}><Input name="price" type="number" min={1} step={1} required defaultValue={listing?.price} /></Field>
          <Field label="Trakheesi permit number" hint="Needed before the advert can go online"><Input name="permitNumber" maxLength={40} defaultValue={listing?.permitNumber} /></Field>
          <Field label="Permit expires on"><Input name="permitExpiry" type="date" defaultValue={listing?.permitExpiry} /></Field>
          <Field label="Property owner"><Select name="ownerId" defaultValue={listing?.ownerId ?? ""}><option value="">Not set</option>{clients.filter((c) => c.kind === "OWNER" || c.id === listing?.ownerId).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
          <AgentSelect value={listing?.agentId} />
          {purpose === "SALE" && <Checkbox checked={offPlan} onChange={(e) => setOffPlan(e.target.checked)} label="Off-plan (still being built)" />}
          {isOffPlan && <Field label="Handover"><Input name="handover" type="date" required defaultValue={listing?.handover} /></Field>}
        </div>
        <Areas />
        <Field label="Description"><Textarea name="description" rows={4} maxLength={4000} defaultValue={listing?.description} /></Field>
      </Form>
    </Modal>
  );
}

/** Leads that can still move forward, as options. */
function OpenLeads({ leadId, onChange }: { leadId: string; onChange: (id: string) => void }) {
  const { leads, clients } = useVisible();
  return (
    <Field label="Lead"><Select required value={leadId} onChange={(e) => onChange(e.target.value)}><option value="">Choose a lead</option>
      {leads.filter((l) => (l.stage !== "WON" && l.stage !== "LOST") || l.id === leadId).map((l) => <option key={l.id} value={l.id}>{clients.find((c) => c.id === l.clientId)?.name}, {l.area}</option>)}
    </Select></Field>
  );
}

export function ViewingModal({ leadId: initial = "", onClose }: Close & { leadId?: string }) {
  const { leads, listings } = useVisible();
  const today = isoDay(useNow());
  const [leadId, setLeadId] = useState(initial);
  const lead = leads.find((l) => l.id === leadId);
  const fits = listings.filter((l) => l.status !== "CLOSED" && (!lead || l.purpose === lead.purpose));
  return (
    <Modal title="Book a viewing" onClose={onClose}>
      <Form submitLabel="Book viewing" onCancel={onClose} onSubmit={async (v) => { await actions.addViewing({ leadId, listingId: v.listingId, date: v.date, clock: v.clock }); toast("Viewing booked"); onClose(); }}>
        <OpenLeads leadId={leadId} onChange={setLeadId} />
        <Field label="Property"><Select key={leadId} name="listingId" required defaultValue={lead?.listingId ?? ""}><option value="">Choose a property</option>{fits.map((l) => <option key={l.id} value={l.id}>{l.ref} {l.title}</option>)}</Select></Field>
        <div className={grid}>
          <Field label="Date"><Input name="date" type="date" required min={today} defaultValue={today} /></Field>
          <Field label="Time (Dubai)"><Input name="clock" type="time" required defaultValue="17:00" /></Field>
        </div>
      </Form>
    </Modal>
  );
}

export function DealModal({ leadId: initial = "", onClose, onSaved }: Close & { leadId?: string; onSaved: (id: string) => void }) {
  const { leads, listings, company } = useVisible();
  const [leadId, setLeadId] = useState(initial);
  const lead = leads.find((l) => l.id === leadId);
  const [picked, setPicked] = useState<string | null>(null);
  const listingId = picked ?? lead?.listingId ?? "";
  const listing = listings.find((l) => l.id === listingId);
  return (
    <Modal title="Open a deal" onClose={onClose}>
      <Form submitLabel="Open deal" onCancel={onClose} onSubmit={async (v) => {
        const id = await actions.addDeal({ leadId, listingId, price: Number(v.price), commissionPercent: Number(v.commissionPercent), agentSharePercent: Number(v.agentSharePercent) });
        toast("Deal opened");
        onClose();
        if (id) onSaved(id);
      }}>
        <OpenLeads leadId={leadId} onChange={(id) => { setLeadId(id); setPicked(null); }} />
        <Field label="Property"><Select required value={listingId} onChange={(e) => setPicked(e.target.value)}><option value="">Choose a property</option>{listings.filter((l) => l.status !== "CLOSED" && (!lead || l.purpose === lead.purpose)).map((l) => <option key={l.id} value={l.id}>{l.ref} {l.title}</option>)}</Select></Field>
        <Field label={listing?.purpose === "RENT" ? "Agreed rent per year (AED)" : "Agreed price (AED)"} hint={listing && `Asking ${money(listing.price)}`}><Input key={listingId} name="price" type="number" min={1} step={1} required defaultValue={listing?.price} /></Field>
        <div className={grid}>
          <Field label="Commission (%)"><Input name="commissionPercent" type="number" min={0} max={100} step="any" required defaultValue={company.defaultCommission} /></Field>
          <Field label="Agent's share of it (%)"><Input name="agentSharePercent" type="number" min={0} max={100} step="any" required defaultValue={company.defaultAgentShare} /></Field>
        </div>
      </Form>
    </Modal>
  );
}

export function TaskModal({ task, onClose }: Close & { task?: Task }) {
  const { users, me } = useVisible();
  return (
    <Modal title={task ? "Edit task" : "Add task"} onClose={onClose}>
      <Form submitLabel="Save task" onCancel={onClose} onSubmit={async (v) => { await actions.saveTask({ title: v.title, details: v.details, status: v.status as TaskStatus, priority: v.priority as Priority, dueOn: v.dueOn || null, assigneeId: v.assigneeId }, task?.id); toast("Task saved"); onClose(); }}>
        <Field label="Task"><Input name="title" required maxLength={150} defaultValue={task?.title} /></Field>
        <Field label="Details"><Textarea name="details" maxLength={2000} defaultValue={task?.details} /></Field>
        <div className={grid}>
          <Field label="Who"><Select name="assigneeId" defaultValue={task?.assigneeId ?? me.id}>{users.filter((u) => u.active || u.id === task?.assigneeId).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</Select></Field>
          <Field label="Due on"><Input name="dueOn" type="date" defaultValue={task?.dueOn ?? ""} /></Field>
          <Field label="Priority"><Select name="priority" defaultValue={task?.priority ?? "MEDIUM"}><Options of={priorityLabels} /></Select></Field>
          <Field label="Status"><Select name="status" defaultValue={task?.status}><Options of={taskLabels} /></Select></Field>
        </div>
      </Form>
    </Modal>
  );
}

/** Shown in clear text, because someone has to pass it on. It only works until the first sign-in. */
export const PasswordField = () => <PasswordInput label="First password" name="password" rules autoComplete="new-password" />;

export function UserModal({ user, onClose }: Close & { user?: User }) {
  const { me } = useVisible();
  const [role, setRole] = useState<Role>(user?.role ?? "AGENT");
  const roles = (Object.keys(roleLabels) as Role[]).filter((r) => me.role === "OWNER" || r === user?.role || (r !== "OWNER" && r !== "MANAGER"));
  return (
    <Modal title={user ? `Edit ${user.name}` : "Add team member"} onClose={onClose}>
      <Form submitLabel={user ? "Save" : "Add to team"} onCancel={onClose} onSubmit={async (v) => {
        if (!isManager(me)) throw new Error("Only the owner or a manager can do this");
        await actions.saveUser({ id: user?.id, password: v.password, name: v.name, email: v.email, phone: v.phone, jobTitle: v.jobTitle, role, brn: v.brn ?? "", brnExpiry: v.brnExpiry ?? "" });
        toast(user ? "Saved" : `${v.name} was added`);
        onClose();
      }}>
        <div className={grid}>
          <Field label="Name"><Input name="name" required minLength={2} maxLength={100} defaultValue={user?.name} /></Field>
          <Field label="Job title"><Input name="jobTitle" maxLength={80} defaultValue={user?.jobTitle} /></Field>
          <Field label="Email (for signing in)"><Input name="email" type="email" required maxLength={150} defaultValue={user?.email} /></Field>
          <Field label="Phone"><Input name="phone" type="tel" required placeholder="+971 50 123 4567" defaultValue={user?.phone} /></Field>
        </div>
        <Field label="Role" hint={roleHelp[role]}><Select value={role} onChange={(e) => setRole(e.target.value as Role)} disabled={user?.id === me.id}>{roles.map((r) => <option key={r} value={r}>{roleLabels[r]}</option>)}</Select></Field>
        {role === "AGENT" && <div className={grid}>
          <Field label="RERA broker number (BRN)"><Input name="brn" maxLength={20} defaultValue={user?.brn} /></Field>
          <Field label="Broker card expires on"><Input name="brnExpiry" type="date" defaultValue={user?.brnExpiry} /></Field>
        </div>}
        {!user && <><PasswordField /><Alert tone="blue">Give them the email and this password. They choose their own password at the first sign-in, and connect their own WhatsApp under Settings.</Alert></>}
      </Form>
    </Modal>
  );
}
