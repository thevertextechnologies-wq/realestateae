"use client";
import { useState } from "react";
import { Plus } from "lucide-react";
import { aiModeLabels, roleHelp, roleLabels } from "@/lib/config";
import { cn, day, daysBetween, isoDay } from "@/lib/format";
import { actions, useNow, useVisible } from "@/lib/store";
import type { Role, User } from "@/lib/types";
import { Alert, attempt, Avatar, Badge, Button, Card, Fact, Field, Form, Modal, PageHeader, Select, TextButton, toast, type Tone } from "@/components/ui";
import { PasswordField, UserModal } from "./forms";

const roleTones: Record<Role, Tone> = { OWNER: "dark", MANAGER: "violet", AGENT: "red", COORDINATOR: "blue", ACCOUNTANT: "green" };
const roleEdges: Record<Role, string> = { OWNER: "border-t-navy", MANAGER: "border-t-violet", AGENT: "border-t-brand", COORDINATOR: "border-t-sky", ACCOUNTANT: "border-t-leaf" };

export function TeamView() {
  const { users, me, leads, deals } = useVisible();
  const today = isoDay(useNow());
  const [editing, setEditing] = useState<User | "new" | null>(null);
  const [leaving, setLeaving] = useState<User | null>(null);
  const [resetting, setResetting] = useState<User | null>(null);
  const mayChange = (u: User) => me.role === "OWNER" || u.id === me.id || (u.role !== "OWNER" && u.role !== "MANAGER");
  const list = [...users].sort((a, b) => Number(b.active) - Number(a.active));
  return (
    <>
      <PageHeader title="Team" subtitle={`${users.filter((u) => u.active).length} people, ${users.filter((u) => u.whatsapp.status === "CONNECTED").length} with WhatsApp on`} action={<Button variant="primary" onClick={() => setEditing("new")}><Plus size={16} /> Add team member</Button>} />
      <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{list.map((u) => {
        const left = u.brnExpiry ? daysBetween(today, u.brnExpiry) : null;
        return (
          <li key={u.id} className={cn("glass flex flex-col rounded-3xl border-t-8 p-5 text-sm", u.active ? roleEdges[u.role] : "border-t-navy/20 opacity-70")}>
            <div className="mb-4 flex items-center gap-3"><Avatar name={u.name} size="size-11" /><span className="min-w-0 flex-1"><span className="block truncate text-base font-semibold">{u.name}</span><span className="block truncate text-muted">{u.jobTitle || roleLabels[u.role]}</span></span><Badge tone={u.active ? roleTones[u.role] : "grey"}>{u.active ? roleLabels[u.role] : "Inactive"}</Badge></div>
            <dl className="mb-4 grid grid-cols-2 gap-3">
              <Fact label="WhatsApp"><Badge tone={u.whatsapp.live ? "green" : u.whatsapp.status === "CONNECTED" ? "gold" : "grey"}>{u.whatsapp.live ? "Linked" : u.whatsapp.status === "CONNECTED" ? "Test mode" : "Off"}</Badge></Fact><Fact label="AI replies">{aiModeLabels[u.aiMode]}</Fact>
              <Fact label="Open leads">{leads.filter((l) => l.agentId === u.id && l.stage !== "WON" && l.stage !== "LOST").length}</Fact><Fact label="Completed deals">{deals.filter((d) => d.agentId === u.id && d.stage === "COMPLETED").length}</Fact>
              <Fact label="Phone">{u.phone}</Fact>
              {u.role === "AGENT" && <Fact label="Broker card">{u.brn || "Not added"}{left !== null && <span className={left <= 30 ? "block text-xs font-semibold text-red-700" : "block text-xs font-normal text-muted"}>{left < 0 ? "Expired" : "Until"} {day(u.brnExpiry)}</span>}</Fact>}
            </dl>
            {mayChange(u) && <div className="mt-auto flex gap-4 border-t border-line pt-3">{u.active ? <><TextButton onClick={() => setEditing(u)}>Edit</TextButton>{u.id !== me.id && <TextButton onClick={() => setResetting(u)}>New password</TextButton>}{u.id !== me.id && u.role !== "OWNER" && <TextButton danger onClick={() => setLeaving(u)}>Deactivate</TextButton>}</> : <TextButton onClick={() => attempt(() => actions.reactivateUser(u.id), `${u.name} is active again`)}>Reactivate</TextButton>}</div>}
          </li>
        );
      })}</ul>
      <Card title="What each role can do" className="mt-5"><dl className="divide-y divide-line">{(Object.keys(roleLabels) as Role[]).map((r) => <div key={r} className="grid gap-1 py-2.5 text-sm sm:grid-cols-[12rem_1fr]"><dt><Badge tone={roleTones[r]}>{roleLabels[r]}</Badge></dt><dd className="text-muted">{roleHelp[r]}</dd></div>)}</dl></Card>
      {editing && <UserModal user={editing === "new" ? undefined : editing} onClose={() => setEditing(null)} />}
      {resetting && <Modal title={`New password for ${resetting.name}`} onClose={() => setResetting(null)}><Form submitLabel="Set password" onCancel={() => setResetting(null)} onSubmit={async (v) => { await actions.resetPassword(resetting.id, v.password); toast("Password set"); setResetting(null); }}><PasswordField /><p className="text-sm text-muted">They are signed out everywhere and choose their own password at the next sign-in.</p></Form></Modal>}
      {leaving && <Modal title={`Deactivate ${leaving.name}`} onClose={() => setLeaving(null)}><Form submitLabel="Deactivate" onCancel={() => setLeaving(null)} onSubmit={async (v) => { await actions.deactivateUser(leaving.id, v.handTo); toast(`${leaving.name} was deactivated`); setLeaving(null); }}>
        <Field label="Who takes over the clients, leads, listings and open work?"><Select name="handTo" required>{users.filter((u) => u.active && u.id !== leaving.id).map((u) => <option key={u.id} value={u.id}>{u.name}, {roleLabels[u.role]}</option>)}</Select></Field>
        <Alert tone="gold">Their WhatsApp is disconnected from the CRM. From now on the owner can read their old client chats.</Alert>
      </Form></Modal>}
    </>
  );
}
