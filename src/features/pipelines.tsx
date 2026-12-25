"use client";
import { useState } from "react";
import Link from "next/link";
import { ArrowDown, ArrowUp, ClipboardList, MessageCircle, Mic, PhoneCall, Play, Plus, Trash2 } from "lucide-react";
import { isManager } from "@/lib/config";
import { cn, dateTime } from "@/lib/format";
import { DAILY_LIMIT, stepLabels, templates, triggerHelp, triggerLabels, unitLabels, waitText } from "@/lib/pipeline";
import { actions, useNow, useVisible } from "@/lib/store";
import type { FollowUp, Lead, Pipeline, PipelineStep, PipelineTrigger } from "@/lib/types";
import { Alert, attempt, Badge, Button, Card, Checkbox, Empty, Field, Form, Input, Modal, Options, PageHeader, Segmented, Select, Textarea, TextButton, toast, type Tone } from "@/components/ui";

const icons = { MESSAGE: MessageCircle, VOICE: Mic, CALL: PhoneCall, TASK: ClipboardList };
const states: Record<FollowUp["status"], [string, Tone]> = { ACTIVE: ["Running", "blue"], DONE: ["Finished", "grey"], REPLIED: ["Client answered", "green"], STOPPED: ["Stopped", "red"] };
const newStep = (): PipelineStep => ({ id: crypto.randomUUID(), kind: "MESSAGE", wait: 1, unit: "DAYS", exact: false, text: "" });
const whenText = (f: FollowUp, now: number) => (f.busy ? "Working on it now" : f.reason ? `${f.reason}. Next try ${dateTime(f.nextAt)}` : f.nextAt <= now ? "Due now" : `Next step ${dateTime(f.nextAt)}`);

/** Why nothing would go out at the moment. */
function Hints() {
  const { me, link, aiReady } = useVisible();
  return (
    <div className="mb-5 space-y-3">
      {!aiReady && <Alert>The AI key is missing on the server, so the AI cannot write. Steps with a fixed text still work.</Alert>}
      {!link.serverOnline && <Alert tone="gold">The WhatsApp server is not running, so nothing starts or goes out by itself. “Do it now” on a lead still works.</Alert>}
      {me.whatsapp.status !== "CONNECTED" ? <Alert tone="gold">Your WhatsApp is not linked, so your follow-ups wait. <Link href="/settings" className="font-semibold underline">Open Settings</Link></Alert>
        : !me.whatsapp.live && <Alert tone="blue">You are in test mode: follow-ups show up in your chats, but nothing reaches a real phone.</Alert>}
      {me.aiMode === "OFF" && <Alert tone="gold">Your AI is off, so no follow-up starts for your leads. <Link href="/settings" className="font-semibold underline">Turn it on</Link></Alert>}
      {me.aiMode === "SUGGEST" && <Alert tone="blue">Your AI is on Suggest: follow-ups become drafts in your chats, and you send them. With Auto they go out by themselves.</Alert>}
    </div>
  );
}

export function PipelinesView() {
  const { pipelines, followUps, clients, users, me } = useVisible();
  const now = useNow();
  const [editing, setEditing] = useState<Partial<Pipeline> | null>(null);
  const [deleting, setDeleting] = useState<Pipeline | null>(null);
  const [view, setView] = useState<"running" | "over">("running");
  const [adding, setAdding] = useState(false);
  const boss = isManager(me);
  const shown = followUps.filter((f) => (f.status === "ACTIVE") === (view === "running"));
  const missing = templates.filter((t) => !pipelines.some((p) => p.name === t.name));
  const addTemplates = async () => {
    setAdding(true);
    await attempt(async () => { for (const t of missing) await actions.savePipeline({ ...t, shared: boss, steps: t.steps.map((s) => ({ ...s, id: crypto.randomUUID() })) }); }, "Added. Read them, change what you like, then turn them on");
    setAdding(false);
  };
  return (
    <>
      <PageHeader title="AI follow-ups" subtitle="The AI writes to your leads step by step and stops as soon as they answer." action={<>
        {missing.length > 0 && <Button disabled={adding} onClick={addTemplates}>{adding ? "Adding…" : "Add ready-made"}</Button>}
        <Button variant="primary" onClick={() => setEditing({})}><Plus size={16} /> New pipeline</Button>
      </>} />
      <Hints />
      {!pipelines.length && <Card section="/follow-ups"><Empty>No pipelines yet. Press “Add ready-made” to start with three examples.</Empty></Card>}
      <div className="grid gap-5 lg:grid-cols-2 xl:grid-cols-3">
        {pipelines.map((p) => {
          const mayChange = !p.shared || boss, running = followUps.filter((f) => f.pipelineId === p.id && f.status === "ACTIVE").length;
          return (
            <Card key={p.id} title={p.name} section="/follow-ups" action={<Badge tone={p.active ? "green" : "grey"}>{p.active ? "On" : "Off"}</Badge>}>
              <p className="flex flex-wrap gap-2"><Badge tone="blue">{triggerLabels[p.trigger]}</Badge><Badge>{p.shared ? "Whole team" : "Only me"}</Badge><Badge>{p.hoursFrom} to {p.hoursTo}</Badge></p>
              <ol className="mt-4 space-y-3">{p.steps.map((s, i) => { const Icon = icons[s.kind]; return (
                <li key={s.id} className="flex gap-3 text-sm"><span className="grid size-8 shrink-0 place-items-center rounded-full bg-navy/7"><Icon size={15} /></span><span className="min-w-0"><span className="block font-semibold">{i + 1}. {stepLabels[s.kind]}, {waitText(s)}</span><span className="line-clamp-2 text-muted">{s.text}</span></span></li>
              ); })}</ol>
              <p className="mt-4 text-sm text-muted">{running} running</p>
              {mayChange && <div className="mt-3 flex flex-wrap items-center gap-4 border-t border-line pt-3">
                <Checkbox checked={p.active} onChange={(e) => attempt(() => actions.setPipelineActive(p.id, e.target.checked), e.target.checked ? "Turned on" : "Turned off")} label="On" />
                <TextButton onClick={() => setEditing(p)}>Edit</TextButton><TextButton danger onClick={() => setDeleting(p)}>Delete</TextButton>
              </div>}
            </Card>
          );
        })}
      </div>
      <Card className="mt-5 overflow-x-auto" title="Leads in a pipeline" section="/leads" action={<Segmented label="Show" options={[["running", "Running"], ["over", "Over"]]} value={view} onChange={setView} />}>
        {!shown.length ? <Empty>{view === "running" ? "Nothing is running." : "Nothing yet."}</Empty> : <table className="w-full min-w-[640px] text-sm">
          <thead className="text-xs text-muted"><tr>{["Client", "Pipeline", "Step", "State", "Agent", ""].map((h) => <th key={h} className="pb-3 pe-4 text-start font-medium">{h}</th>)}</tr></thead>
          <tbody className="divide-y divide-line">{shown.slice(0, 100).map((f) => (
            <tr key={f.id}><td className="py-3 pe-4"><Link href={`/leads/${f.leadId}`} className="font-semibold hover:text-brand">{clients.find((c) => c.id === f.clientId)?.name ?? "Unknown"}</Link></td><td className="pe-4">{f.pipeline}</td><td className="whitespace-nowrap pe-4 tabular-nums">{Math.min(f.step + 1, f.steps)} of {f.steps}</td>
              <td className="pe-4"><Badge tone={states[f.status][1]}>{states[f.status][0]}</Badge><span className="mt-1 block text-xs text-muted">{f.status === "ACTIVE" ? whenText(f, now) : f.reason}</span></td><td className="pe-4">{users.find((u) => u.id === f.userId)?.name}</td>
              <td className="text-end">{f.status === "ACTIVE" && <TextButton danger onClick={() => attempt(() => actions.stopFollowUp(f.id), "Stopped")}>Stop</TextButton>}</td></tr>
          ))}</tbody>
        </table>}
      </Card>
      {editing && <PipelineModal pipeline={editing} boss={boss} onClose={() => setEditing(null)} />}
      {deleting && <Modal title={`Delete ${deleting.name}?`} onClose={() => setDeleting(null)}><Form submitLabel="Delete" onCancel={() => setDeleting(null)} onSubmit={async () => { await actions.deletePipeline(deleting.id); toast("Deleted"); setDeleting(null); }}><p className="text-sm">Its running follow-ups end, and its history is deleted. Messages in your chats stay.</p></Form></Modal>}
    </>
  );
}

function PipelineModal({ pipeline: p, boss, onClose }: { pipeline: Partial<Pipeline>; boss: boolean; onClose: () => void }) {
  const [steps, setSteps] = useState(p.steps ?? [{ ...newStep(), wait: 0 }]);
  const [trigger, setTrigger] = useState<PipelineTrigger>(p.trigger ?? "NEW_LEAD");
  const change = (id: string, more: Partial<PipelineStep>) => setSteps(steps.map((s) => (s.id === id ? { ...s, ...more } : s)));
  const move = (i: number, by: number) => { const next = [...steps]; [next[i], next[i + by]] = [next[i + by], next[i]]; setSteps(next); };
  return (
    <Modal wide title={p.id ? "Edit pipeline" : "New pipeline"} onClose={onClose}>
      <Form submitLabel="Save pipeline" onCancel={onClose} onSubmit={async (v) => {
        await actions.savePipeline({ id: p.id, name: v.name, shared: v.shared === "on", trigger, prompt: v.prompt, hoursFrom: v.hoursFrom, hoursTo: v.hoursTo, steps: steps.map((s) => ({ ...s, exact: s.kind === "TASK" || (s.kind !== "CALL" && s.exact), text: s.text.trim() })) });
        toast(p.active ? "Saved" : "Saved. Turn it on when you are ready");
        onClose();
      }}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name"><Input name="name" required maxLength={60} defaultValue={p.name} /></Field>
          <Field label="Starts" hint={triggerHelp[trigger]}><Select value={trigger} onChange={(e) => setTrigger(e.target.value as PipelineTrigger)}><Options of={triggerLabels} /></Select></Field>
          <Field label="Send from"><Input name="hoursFrom" type="time" required defaultValue={p.hoursFrom ?? "09:00"} /></Field><Field label="Send until"><Input name="hoursTo" type="time" required defaultValue={p.hoursTo ?? "18:00"} /></Field>
        </div>
        <Field label="Instructions for the AI (system prompt)" hint="The goal and the tone. The AI also follows this when the client answers. Do not write private client details here: the text goes to the AI service."><Textarea name="prompt" rows={5} maxLength={4000} defaultValue={p.prompt} placeholder="Goal: find out what the client needs and offer a viewing. Be friendly and short." /></Field>
        <fieldset><legend className="text-sm font-medium">Steps</legend>
          <ol className="mt-2 space-y-3">{steps.map((s, i) => (
            <li key={s.id} className="inset-panel rounded-2xl p-3">
              <div className="flex flex-wrap items-end gap-3">
                <Field label={`Step ${i + 1}`} className="min-w-44 flex-1"><Select value={s.kind} onChange={(e) => change(s.id, { kind: e.target.value as PipelineStep["kind"] })}><Options of={stepLabels} /></Select></Field>
                <Field label="Wait" className="w-24"><Input type="number" min={0} max={365} required value={s.wait} onChange={(e) => change(s.id, { wait: Number(e.target.value) })} /></Field>
                <Field label="Unit" className="w-32"><Select value={s.unit} onChange={(e) => change(s.id, { unit: e.target.value as PipelineStep["unit"] })}><Options of={unitLabels} /></Select></Field>
                <span className="flex">{([["Move up", ArrowUp, () => move(i, -1), i === 0], ["Move down", ArrowDown, () => move(i, 1), i === steps.length - 1], ["Remove step", Trash2, () => setSteps(steps.filter((x) => x.id !== s.id)), steps.length === 1]] as const).map(([label, Icon, run, off]) => <button key={label} type="button" aria-label={label} disabled={off} onClick={run} className={cn("grid size-10 place-items-center rounded-full hover:bg-navy/7 disabled:opacity-30", label === "Remove step" && "text-red-700")}><Icon size={16} /></button>)}</span>
              </div>
              <Field className="mt-3" label={s.kind === "TASK" ? "Task" : s.kind === "CALL" ? "What the AI should reach in the call" : s.exact ? "Text to send" : "What the AI should write"} hint={s.kind === "TASK" ? "The whole team can read tasks, so do not write client names." : s.kind === "CALL" ? "Only from 9:00 to 18:00. When the AI cannot call, a task for the agent is made instead." : s.exact ? "{name}, {agent} and {company} are filled in. The AI does not change it." : undefined}><Textarea required rows={2} minLength={3} maxLength={1000} value={s.text} onChange={(e) => change(s.id, { text: e.target.value })} /></Field>
              {s.kind !== "TASK" && s.kind !== "CALL" && <Checkbox checked={s.exact} onChange={(e) => change(s.id, { exact: e.target.checked })} label="Send my text word for word, without AI writing" />}
            </li>
          ))}</ol>
          <Button className="mt-3" disabled={steps.length >= 10} onClick={() => setSteps([...steps, newStep()])}><Plus size={16} /> Add step</Button>
        </fieldset>
        {boss && <Checkbox name="shared" defaultChecked={p.shared ?? true} label="For the whole team. Otherwise only for my own leads" />}
        <p className="text-sm text-muted">Only clients who agreed or wrote first get messages, and at most {DAILY_LIMIT} follow-ups go out per number and day. It stops when the client answers.</p>
      </Form>
    </Modal>
  );
}

/** On a lead: where it stands, start, stop, or do the next step now. */
export function FollowUpCard({ lead }: { lead: Lead }) {
  const { pipelines, followUps, me } = useVisible();
  const now = useNow();
  const [chosen, setChosen] = useState("");
  const mine = followUps.filter((f) => f.leadId === lead.id), running = mine.find((f) => f.status === "ACTIVE");
  const on = pipelines.filter((p) => p.active), own = lead.agentId === me.id, closed = lead.stage === "WON" || lead.stage === "LOST";
  const pick = on.some((p) => p.id === chosen) ? chosen : on[0]?.id;
  return (
    <Card title="AI follow-up" section="/follow-ups">
      {mine.map((f) => (
        <div key={f.id} className="border-b border-line py-3 text-sm first:pt-0 last:border-0">
          <p className="flex flex-wrap items-center justify-between gap-2"><span className="font-semibold">{f.pipeline}</span><Badge tone={states[f.status][1]}>{states[f.status][0]}</Badge></p>
          <p className="mt-1 text-muted">{f.status === "ACTIVE" ? `Step ${f.step + 1} of ${f.steps}. ${whenText(f, now)}` : f.reason}</p>
          {f.log.length > 0 && <ul className="mt-2 space-y-1 text-xs text-muted">{f.log.map((x) => <li key={x.at}>{dateTime(x.at)}: step {x.step}, {x.did.toLowerCase()}</li>)}</ul>}
          {f.status === "ACTIVE" && <p className="mt-2 flex gap-4">{f.userId === me.id && <TextButton disabled={f.busy} onClick={() => attempt(() => actions.runFollowUp(f.id), "The AI is on it. This can take a minute")}><Play size={13} className="me-1 inline" />Do it now</TextButton>}<TextButton danger onClick={() => attempt(() => actions.stopFollowUp(f.id), "Stopped")}>Stop</TextButton></p>}
        </div>
      ))}
      {!running && !closed && (!own ? <p className="text-sm text-muted">Only the agent of this lead can start one: the messages go out from their number.</p>
        : !on.length ? <p className="text-sm text-muted">No pipeline is on. <Link href="/follow-ups" className="font-semibold text-brand hover:underline">Open AI follow-ups</Link></p>
        : <div className="mt-2 flex flex-wrap items-end gap-3"><Field label="Pipeline" className="min-w-44 flex-1"><Select value={pick} onChange={(e) => setChosen(e.target.value)}>{on.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field><Button variant="primary" onClick={() => attempt(() => actions.startFollowUp(lead.id, pick!), "Started")}>Start</Button></div>)}
      {!mine.length && closed && <p className="text-sm text-muted">This lead is closed.</p>}
    </Card>
  );
}
