"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, Bot, Check, FlaskConical, MessageCircle, PhoneMissed, Plus, ScrollText, Send } from "lucide-react";
import { aiModeHelp, aiModeLabels, canOpen, clientKinds, isManager, stageLabels } from "@/lib/config";
import { ago, callLength, cn, dateTime, shortMoney } from "@/lib/format";
import { actions, effectiveAiMode, useMessages, useNow, useVisible } from "@/lib/store";
import type { AiMode, Chat } from "@/lib/types";
import { Alert, attempt, Avatar, Badge, Button, buttonClass, Empty, Fact, Field, Form, Modal, PageHeader, SearchBox, Select, Textarea, TextButton, type Tone } from "@/components/ui";
import { WhatsAppTabs } from "@/components/whatsapp-tabs";
import { Recorder } from "@/components/recorder";
import { LeadModal } from "./forms";
import { stageTones } from "./leads";

const aiTones: Record<AiMode, Tone> = { OFF: "grey", SUGGEST: "blue", AUTO: "green" };

export function InboxView() {
  const chatId = useParams<{ id?: string }>().id;
  const { chats, clients, everyone, users, me } = useVisible();
  const now = useNow();
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [whose, setWhose] = useState("me");
  const [starting, setStarting] = useState(false);
  const q = search.trim().toLowerCase();
  const nameOf = (c: Chat) => everyone.find((x) => x.id === c.clientId)?.name ?? "Client";
  const shown = chats
    .filter((c) => (whose === "all" || c.userId === (whose === "me" ? me.id : whose)) && nameOf(c).toLowerCase().includes(q))
    .sort((a, b) => (b.last?.at ?? Number.MAX_SAFE_INTEGER) - (a.last?.at ?? Number.MAX_SAFE_INTEGER));
  const chat = chats.find((c) => c.id === chatId);
  const connected = me.whatsapp.status === "CONNECTED";
  return (
    <>
      <div className={cn(chatId && "max-md:hidden")}>
        <WhatsAppTabs />
        <PageHeader title="WhatsApp chats" subtitle={connected ? `Test mode on ${me.whatsapp.number}: nothing is sent to a real phone yet` : "Your WhatsApp is not turned on"} action={connected ? <Button data-tour="new-chat" variant="primary" disabled={!clients.length} onClick={() => setStarting(true)}><Plus size={16} /> New chat</Button> : <Link href="/settings" data-tour="new-chat" className={buttonClass("primary")}>Turn on WhatsApp</Link>} />
      </div>
      <div className="glass grid h-[calc(100dvh-16rem)] min-h-96 overflow-hidden rounded-3xl max-md:h-[calc(100dvh-7rem)] md:grid-cols-[18rem_1fr] xl:grid-cols-[18rem_1fr_16rem]">
        <aside data-tour="chats" className={cn("flex min-h-0 flex-col border-line md:border-e", chatId && "max-md:hidden")}>
          <div className="space-y-2 border-b border-line p-3">
            <SearchBox label="Search chats" value={search} onChange={setSearch} />
            {isManager(me) && <Select aria-label="Whose inbox" value={whose} onChange={(e) => setWhose(e.target.value)} className="mt-0!"><option value="me">My inbox</option><option value="all">Everyone</option>{users.filter((u) => u.id !== me.id).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</Select>}
          </div>
          <ul className="min-h-0 flex-1 overflow-y-auto p-2">
            {shown.map((c) => {
              const { last } = c;
              return (
                <li key={c.id}>
                  <Link href={`/inbox/${c.id}`} aria-current={c.id === chatId ? "true" : undefined} className={cn("flex items-center gap-3 rounded-2xl p-2.5 text-sm", c.id === chatId ? "bg-gold-soft" : "hover:bg-navy/5")}>
                    <Avatar name={nameOf(c)} />
                    <span className="min-w-0 flex-1">
                      <span className="flex justify-between gap-2"><span className={cn("truncate", c.unread ? "font-bold" : "font-semibold")}>{nameOf(c)}</span>{last && <span className="shrink-0 text-xs text-muted">{ago(last.at, now)}</span>}</span>
                      <span className="block truncate text-muted">{last ? `${last.author === "AI" ? "AI: " : last.author === "PERSON" ? "You: " : ""}${last.body}` : "No messages yet"}</span>
                      {(c.handover || c.userId !== me.id) && <span className="mt-1 flex flex-wrap gap-1">{c.handover && <Badge tone="red">Needs a person</Badge>}{c.userId !== me.id && <Badge>{users.find((u) => u.id === c.userId)?.name}</Badge>}</span>}
                    </span>
                    {c.unread > 0 && <span aria-label="Unread" className="size-2.5 shrink-0 rounded-full bg-brand" />}
                  </Link>
                </li>
              );
            })}
            {!shown.length && <li><Empty>{chats.length ? "No chats here." : "No chats yet. Turn on WhatsApp, add a client, then start a chat."}</Empty></li>}
          </ul>
        </aside>
        {chat ? <Thread key={chat.id} chat={chat} /> : (
          <div className="grid place-items-center p-6 text-center text-sm text-muted max-md:hidden"><span><MessageCircle size={34} aria-hidden className="mx-auto mb-3 text-gold-dark" />{chatId ? "This chat was not found." : "Choose a chat to read it."}</span></div>
        )}
      </div>
      {starting && (
        <Modal title="New chat" onClose={() => setStarting(false)}>
          <Form submitLabel="Open chat" onCancel={() => setStarting(false)} onSubmit={async (v) => { const id = await actions.openChat(v.clientId); setStarting(false); router.push(`/inbox/${id}`); }}>
            <Field label="Client" hint="Only clients in the CRM can be written to. Add a new person under Clients first."><Select name="clientId" required>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}, {c.phone}</option>)}</Select></Field>
          </Form>
        </Modal>
      )}
    </>
  );
}

function Thread({ chat }: { chat: Chat }) {
  const { everyone, users, leads, calls, me, voiceReady } = useVisible();
  const { messages, error } = useMessages(chat);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [demo, setDemo] = useState(false);
  const [addLead, setAddLead] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const client = everyone.find((c) => c.id === chat.clientId);
  const owner = users.find((u) => u.id === chat.userId)!;
  const mine = chat.userId === me.id;
  const mode = effectiveAiMode(chat, owner);
  const count = messages?.length ?? 0;
  const lastId = messages?.at(-1)?.id;
  const unread = mine && chat.unread > 0;
  useEffect(() => {
    const box = end.current?.parentElement;
    box?.scrollTo({ top: box.scrollHeight });
  }, [lastId]);
  useEffect(() => { if (unread) actions.readChat(chat.id).catch(() => {}); }, [chat.id, unread]);
  if (!client) return <Empty>This client was not found.</Empty>;
  const send = (body: string) => attempt(() => actions.sendMessage(chat.id, body));
  const theirLeads = leads.filter((l) => l.clientId === client.id);
  const theirCalls = calls.filter((c) => c.clientId === client.id);
  const allowed = client.optIn || chat.clientWrote;
  return (
    <>
      <section className="flex min-h-0 min-w-0 flex-col">
        <header className="flex flex-wrap items-center gap-3 border-b border-line p-3">
          <Link href="/inbox" aria-label="All chats" className="grid size-9 place-items-center rounded-full hover:bg-gold-soft md:hidden"><ArrowLeft size={18} /></Link>
          <Avatar name={client.name} />
          <span className="min-w-0 flex-1 text-sm"><span className="block truncate font-semibold">{client.name}</span><span className="block truncate text-muted">{client.phone}</span></span>
          {mine ? (
            <label title={aiModeHelp[mode]} className="flex items-center gap-2 text-sm font-semibold"><Bot size={17} aria-hidden /> <span className="max-sm:sr-only">AI</span>
              <Select aria-label="AI in this chat" value={chat.aiMode ?? ""} onChange={(e) => attempt(() => actions.setChatAi(chat.id, (e.target.value || null) as AiMode | null))} className="mt-0! w-auto!">
                <option value="">My default ({aiModeLabels[owner.aiMode]})</option>{(Object.keys(aiModeLabels) as AiMode[]).map((m) => <option key={m} value={m}>{aiModeLabels[m]}</option>)}
              </Select>
            </label>
          ) : <Badge tone={aiTones[mode]}>AI: {aiModeLabels[mode]}</Badge>}
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          {!messages ? <Empty>{error || "Loading messages…"}</Empty> : !count && <Empty>No messages yet.</Empty>}
          <ul aria-live="polite" className="space-y-2">
            {messages?.map((m) => m.author === "SYSTEM" ? <li key={m.id} className="py-1 text-center text-xs text-muted">{m.body}</li> : (
              <li key={m.id} className={cn("flex", m.author !== "CLIENT" && "justify-end")}>
                <div className={cn("max-w-[80%] rounded-3xl px-4 py-2.5 text-sm", m.author === "CLIENT" ? "border border-navy/8 bg-silk" : m.author === "AI" ? "bg-sky-soft" : "bg-navy text-silk")}>
                  {m.author === "AI" && <span className="mb-0.5 flex items-center gap-1 text-xs font-semibold text-sky-dark"><Bot size={13} aria-hidden /> AI</span>}
                  {m.voice && <audio controls preload="none" src={`/api/voice/${m.id}`} aria-label="Voice message" className="mb-1.5 h-9 w-56 max-w-full" />}
                  <span dir="auto" className="block whitespace-pre-wrap break-words">{m.body}</span>
                  <span className={cn("mt-0.5 block text-end text-xs", m.author === "PERSON" ? "text-silk/70" : "text-muted")}>{dateTime(m.at)}</span>
                </div>
              </li>
            ))}
          </ul>
          <div ref={end} />
        </div>
        <div className="space-y-2 border-t border-line p-3">
          {!mine ? <Alert tone="blue">You are reading {owner.name}&apos;s inbox. Only {owner.name} can reply from this number.</Alert> : <>
            {chat.handover && mode !== "OFF" && <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-gold-soft px-4 py-2 text-sm text-gold-dark"><span>AI is paused: {chat.handover}</span><TextButton onClick={() => attempt(() => actions.giveBackToAi(chat.id))}>Let AI continue</TextButton></div>}
            {chat.draft && (
              <div className="rounded-2xl bg-sky-soft p-3 text-sm"><p className="mb-1 text-xs font-semibold text-sky-dark">AI suggests</p><p dir="auto">{chat.draft}</p>
                <div className="mt-2 flex flex-wrap gap-2"><Button variant="dark" onClick={() => send(chat.draft!)}><Check size={15} /> Send</Button><Button onClick={() => { setText(chat.draft!); void attempt(() => actions.dropDraft(chat.id)); }}>Edit</Button><Button onClick={() => attempt(() => actions.dropDraft(chat.id))}>Dismiss</Button></div>
              </div>
            )}
            {me.whatsapp.status !== "CONNECTED" ? <Alert tone="gold">Your WhatsApp is not turned on. <Link href="/settings" className="font-semibold underline">Turn it on</Link> to reply.</Alert>
              : !allowed ? <Alert tone="gold">This client has not agreed to WhatsApp messages and has never written to you. Ask them first, then tick the permission in their profile.</Alert>
              : (
                <form onSubmit={async (e) => { e.preventDefault(); if (sending || !text.trim()) return; setSending(true); if (await send(text)) setText(""); setSending(false); }} className="flex items-end gap-2">
                  <textarea dir="auto" aria-label={`Message ${client.name}`} placeholder="Write a message" rows={1} maxLength={4000} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); e.currentTarget.form?.requestSubmit(); } }} className="field-sizing-content max-h-36 min-h-11 flex-1 resize-none rounded-3xl border border-navy/20 bg-silk px-4 py-2.5 text-sm outline-none focus:border-gold" />
                  <Button type="submit" variant="primary" aria-label="Send" disabled={sending || !text.trim()} className="size-11 p-0!"><Send size={17} /></Button>
                </form>
              )}
            <div className="flex flex-wrap gap-x-4"><TextButton onClick={() => setDemo(true)} className="text-muted!"><FlaskConical size={14} className="me-1 inline" />Test: client writes</TextButton><TextButton onClick={() => attempt(() => actions.testMissedCall(chat.id))} className="text-muted!"><PhoneMissed size={14} className="me-1 inline" />Test: missed call</TextButton><Link href="/ai-log" className="min-h-8 text-sm font-semibold text-muted hover:underline"><ScrollText size={14} className="me-1 inline" />AI log</Link></div>
          </>}
        </div>
      </section>
      <aside className="min-h-0 space-y-5 overflow-y-auto border-s border-line p-4 max-xl:hidden">
        <dl className="space-y-3"><Fact label="Type">{clientKinds[client.kind]}</Fact><Fact label="Language">{client.language}</Fact><Fact label="Notes">{client.notes || "–"}</Fact></dl>
        {canOpen(me.role, "/clients") && <Link href={`/clients/${client.id}`} className="block text-sm font-semibold text-brand hover:underline">Open profile</Link>}
        <div><h2 className="mb-2 text-sm font-semibold">Calls</h2>{theirCalls.length ? <ul className="space-y-2 text-sm">{theirCalls.slice(0, 5).map((c) => <li key={c.id} className="rounded-2xl bg-teal-soft p-3"><span className="flex justify-between gap-2 font-semibold"><span>{c.outcome === "MISSED" ? "Missed" : callLength(c.seconds)}</span><span className="font-normal text-muted">{dateTime(c.at)}</span></span>{c.summary}</li>)}</ul> : <p className="text-sm text-muted">No calls yet.</p>}</div>
        {canOpen(me.role, "/leads") && <div><h2 className="mb-2 text-sm font-semibold">Leads</h2>
          <ul className="space-y-2">{theirLeads.map((l) => <li key={l.id}><Link href={`/leads/${l.id}`} className="inset-panel block rounded-2xl p-3 text-sm hover:border-gold"><span className="block font-semibold">{l.area}</span><span className="flex items-center justify-between gap-2 text-muted">{shortMoney(l.budget)}<Badge tone={stageTones[l.stage]}>{stageLabels[l.stage]}</Badge></span></Link></li>)}</ul>
          <TextButton onClick={() => setAddLead(true)}>Add lead</TextButton></div>}
      </aside>
      {addLead && <LeadModal clientId={client.id} onClose={() => setAddLead(false)} />}
      {demo && (
        <Modal title={`Write as ${client.name}`} onClose={() => setDemo(false)}>
          <Form submitLabel="Receive message" onCancel={() => setDemo(false)} onSubmit={async (v) => { await actions.testClientMessage(chat.id, v.body); setDemo(false); }}>
            <p className="text-sm text-muted">Try the AI without a real phone. It answers from your published listings and the facts under AI assistant, usually within one or two minutes.</p>
            {voiceReady && <><Recorder onDone={async (sound) => { await actions.testClientVoice(chat.id, sound); setDemo(false); }} /><p className="text-sm text-muted">or write:</p></>}
            <Field label="Message"><Textarea name="body" required maxLength={1000} placeholder="Hi, what do you have in Dubai Marina?" /></Field>
          </Form>
        </Modal>
      )}
    </>
  );
}
