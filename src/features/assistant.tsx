"use client";
import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { languages } from "@/lib/config";
import { actions, useDb } from "@/lib/store";
import type { Assistant } from "@/lib/types";
import { Alert, Button, Card, Checkbox, Field, Form, Input, PageHeader, Select, Textarea, toast } from "@/components/ui";

export function AssistantView() {
  const { assistant, aiReady } = useDb();
  const [facts, setFacts] = useState(assistant.knowledge);
  const change = (id: string, key: "question" | "answer", value: string) => setFacts(facts.map((f) => (f.id === id ? { ...f, [key]: value } : f)));
  return (
    <>
      <PageHeader title="AI assistant" subtitle="Shared by the whole team. Each person turns it on or off for their own number under Settings." />
      <div className="mb-5">{aiReady ? <Alert tone="blue">AI replies work, so you can try them in a chat. Calls are not connected yet.</Alert> : <Alert>The AI key is missing on the server, so every chat goes to a person.</Alert>}</div>
      <Form submitLabel="Save assistant" onSubmit={async (v) => {
        const chosen = languages.filter((l) => v[`lang-${l}`] === "on");
        if (!chosen.length) throw new Error("Choose at least one language");
        await actions.saveAssistant({ name: v.name, greeting: v.greeting, languages: chosen, when: v.when as Assistant["when"], hoursFrom: v.hoursFrom, hoursTo: v.hoursTo, handoverWords: v.handoverWords, mayBookViewings: v.mayBookViewings === "on", maySendListings: v.maySendListings === "on", voice: v.voice, recordCalls: v.recordCalls === "on", knowledge: facts.map((f) => ({ ...f, question: f.question.trim(), answer: f.answer.trim() })) });
        toast("Assistant saved");
      }}>
        <div className="grid gap-5 lg:grid-cols-2">
          <Card title="How it introduces itself" section="/assistant"><div className="space-y-4">
            <Field label="Name"><Input name="name" required maxLength={40} defaultValue={assistant.name} /></Field>
            <Field label="Greeting" hint="{name}, {agent} and {company} are filled in. Keep it clear that this is an assistant, not a person."><Textarea name="greeting" required maxLength={400} defaultValue={assistant.greeting} /></Field>
            <fieldset><legend className="text-sm font-medium">Languages</legend><div className="grid grid-cols-2 sm:grid-cols-3">{languages.map((l) => <Checkbox key={l} name={`lang-${l}`} defaultChecked={assistant.languages.includes(l)} label={l} />)}</div></fieldset>
          </div></Card>
          <Card title="What it may do" section="/leads"><div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-3"><Field label="Replies by itself"><Select name="when" defaultValue={assistant.when}><option value="ALWAYS">Always</option><option value="AFTER_HOURS">Outside work hours</option></Select></Field><Field label="Work starts"><Input name="hoursFrom" type="time" required defaultValue={assistant.hoursFrom} /></Field><Field label="Work ends"><Input name="hoursTo" type="time" required defaultValue={assistant.hoursTo} /></Field></div>
            <div><Checkbox name="maySendListings" defaultChecked={assistant.maySendListings} label="Send details of published listings" /><Checkbox name="mayBookViewings" defaultChecked={assistant.mayBookViewings} label="Ask for a viewing time, then call the agent to confirm" /></div>
            <Field label="Words that call a person" hint="Separate with commas. The AI stops and the agent gets the chat."><Textarea name="handoverWords" maxLength={500} defaultValue={assistant.handoverWords} /></Field>
          </div></Card>
          <Card title="Calls (ElevenLabs)" section="/calls"><div className="space-y-4">
            <p className="text-sm text-muted">After a missed WhatsApp call, the client gets a link and talks to the AI in the browser. No phone number is needed.</p>
            <Field label="Voice"><Select name="voice" defaultValue={assistant.voice}>{["Calm female", "Warm male", "Clear female", "Deep male"].map((x) => <option key={x}>{x}</option>)}</Select></Field>
            <Checkbox name="recordCalls" defaultChecked={assistant.recordCalls} label="Record calls and keep the transcript. The AI says so at the start of the call." />
          </div></Card>
          <Card title="Facts it may use" section="/clients" action={<Button onClick={() => setFacts([...facts, { id: crypto.randomUUID(), question: "", answer: "" }])}><Plus size={16} /> Add fact</Button>}>
            <p className="mb-4 text-sm text-muted">If the answer is not here or in a listing, the AI calls a person instead of guessing.</p>
            <ul className="space-y-4">{facts.map((f) => <li key={f.id} className="inset-panel rounded-2xl p-3"><div className="flex items-end gap-2"><Field label="Question" className="flex-1"><Input required maxLength={200} value={f.question} onChange={(e) => change(f.id, "question", e.target.value)} /></Field><button type="button" aria-label="Remove this fact" onClick={() => setFacts(facts.filter((x) => x.id !== f.id))} className="grid size-10 place-items-center rounded-full text-red-700 hover:bg-red-50"><Trash2 size={16} /></button></div><Field label="Answer" className="mt-2"><Textarea required rows={2} maxLength={1000} value={f.answer} onChange={(e) => change(f.id, "answer", e.target.value)} /></Field></li>)}</ul>
          </Card>
        </div>
      </Form>
    </>
  );
}
