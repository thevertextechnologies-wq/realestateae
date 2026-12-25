"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Bot, Check, Ear, Mic, PhoneCall, ShieldAlert, Volume2, Wrench, X } from "lucide-react";
import { cn, dateTime } from "@/lib/format";
import { request } from "@/lib/store";
import type { AiLog, AiRun, AiRunDetails, AiRunStatus, AiStep } from "@/lib/types";
import { Alert, Badge, Button, Card, Empty, errorText, Fact, Modal, PageHeader, PageLoading, Segmented, type Tone } from "@/components/ui";

const statuses: Record<AiRunStatus, [string, Tone]> = { RUNNING: ["Working", "gold"], ANSWERED: ["Answered", "green"], DRAFTED: ["Draft written", "blue"], HANDED_OVER: ["Called a person", "violet"], SKIPPED: ["Not used", "grey"], FAILED: ["Failed", "red"] };
const tools: Record<string, string> = { search_listings: "Searched the listings", save_needs: "Saved what the client wants", request_viewing: "Asked for a viewing", hand_over: "Called a person" };
const icons = { MODEL: Bot, TOOL: Wrench, RULE: ShieldAlert, HEARING: Ear, SPEECH: Volume2 };
const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
const titleOf = (s: AiStep) => s.type === "MODEL" ? (s.ok ? "The AI thought" : "This model did not answer") : s.type === "TOOL" ? (tools[s.name] ?? s.name) : s.type === "RULE" ? `Rule: ${s.name}` : s.type === "HEARING" ? "Listened to the voice message" : "Spoke the answer";

export function AiLogView() {
  const [log, setLog] = useState<AiLog | null>(null);
  const [error, setError] = useState("");
  const [older, setOlder] = useState<AiRun[]>([]);
  const [moreOlder, setMoreOlder] = useState<boolean | null>(null);
  const [show, setShow] = useState<"all" | "person" | "failed">("all");
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    let gone = false;
    const load = async () => {
      if (document.visibilityState !== "visible") return;
      try { const fresh = await request<AiLog>("ai-log"); if (!gone) { setLog(fresh); setError(""); } } catch (e) { if (!gone) setError(errorText(e)); }
    };
    void load();
    const every = setInterval(load, 5000);
    return () => { gone = true; clearInterval(every); };
  }, []);
  if (!log) return error ? <Alert>{error}</Alert> : <PageLoading />;
  const all = [...new Map([...older, ...log.runs].map((r) => [r.id, r])).values()].sort((a, b) => b.at - a.at);
  const runs = all.filter((r) => show === "all" || r.status === (show === "failed" ? "FAILED" : "HANDED_OVER"));
  const loadOlder = async () => {
    try { const next = await request<AiLog>(`ai-log?before=${all.at(-1)!.at}`); setOlder([...older, ...log.runs, ...next.runs]); setMoreOlder(next.more); } catch (e) { setError(errorText(e)); }
  };
  const { day } = log;
  return (
    <>
      <PageHeader title="AI log" subtitle="Every answer of the AI, step by step. Names and phone numbers are hidden, and entries are deleted after 90 days." />
      <Card section="/ai-log" title="Last 24 hours" className="mb-5">
        <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6"><Fact label="Messages to the AI">{day.total}</Fact><Fact label="Answered or drafted">{day.answered}</Fact><Fact label="Called a person">{day.handedOver}</Fact><Fact label="Failed">{day.failed}</Fact><Fact label="Average time">{seconds(day.averageMs)}</Fact><Fact label="Requests to models">{day.modelCalls}</Fact></dl>
      </Card>
      <div className="mb-4"><Segmented label="Show" options={[["all", "All"], ["person", "Called a person"], ["failed", "Failed"]]} value={show} onChange={setShow} /></div>
      {error && <div className="mb-4"><Alert>{error}</Alert></div>}
      <Card>
        {!runs.length ? <Empty>Nothing here yet. Write a test message in a chat and the AI&apos;s steps show up here.</Empty> : (
          <ul className="divide-y divide-line">{runs.map((r) => (
            <li key={r.id}>
              <button type="button" onClick={() => setOpen(r.id)} className="flex w-full flex-wrap items-start gap-x-3 gap-y-1 rounded-2xl px-2 py-3 text-start text-sm hover:bg-navy/5">
                <span className="min-w-0 flex-1 basis-60"><span className="flex items-center gap-1.5 font-semibold">{r.kind === "VOICE" && <Mic size={14} aria-label="Voice" />}{r.kind === "CALL" && <PhoneCall size={14} aria-label="Call" />}{r.client}</span><span className="block truncate">{r.question}</span>{(r.reason || r.reply) && <span className="block truncate text-muted">{r.reason || r.reply}</span>}</span>
                <span className="flex flex-col items-end gap-1"><Badge tone={statuses[r.status][1]}>{statuses[r.status][0]}</Badge><span className="text-xs text-muted">{dateTime(r.at)}, {r.person}</span><span className="text-xs text-muted">{r.toolCalls} {r.toolCalls === 1 ? "tool" : "tools"}{r.status !== "RUNNING" && `, ${seconds(r.ms)}`}</span></span>
              </button>
            </li>
          ))}</ul>
        )}
        {(moreOlder ?? log.more) && <div className="mt-4 text-center"><Button onClick={loadOlder}>Show older</Button></div>}
      </Card>
      {open && <RunModal id={open} onClose={() => setOpen(null)} />}
    </>
  );
}

function RunModal({ id, onClose }: { id: string; onClose: () => void }) {
  const [run, setRun] = useState<AiRunDetails | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => { try { setRun(await request<AiRunDetails>(`ai-log/${id}`)); } catch (e) { setError(errorText(e)); } }, [id]);
  const working = !run || run.status === "RUNNING";
  useEffect(() => {
    if (!working) return;
    const first = setTimeout(load, 0), every = setInterval(load, 2000);
    return () => { clearTimeout(first); clearInterval(every); };
  }, [load, working]);
  return (
    <Modal wide title="What the AI did" onClose={onClose}>
      {!run ? (error ? <Alert>{error}</Alert> : <Empty>Loading…</Empty>) : <>
        <div className="mb-5 space-y-2 text-sm">
          <p className="flex flex-wrap items-center gap-2"><Badge tone={statuses[run.status][1]}>{statuses[run.status][0]}</Badge><b className="font-semibold">{run.client}</b><span className="text-muted">{dateTime(run.at)}, {run.person}&apos;s number</span><Link href={`/inbox/${run.chatId}`} className="font-semibold text-brand hover:underline">Open the chat</Link></p>
          <p className="w-fit max-w-[85%] rounded-2xl border border-navy/10 px-3 py-2" dir="auto">{run.question}</p>
          {run.reply && <p className="ms-auto w-fit max-w-[85%] rounded-2xl bg-sky-soft px-3 py-2" dir="auto">{run.reply}</p>}
          {run.reason && <p className="text-muted">Reason: {run.reason}</p>}
        </div>
        <ol className="space-y-3">{run.steps.map((s) => {
          const Icon = icons[s.type];
          return (
            <li key={s.id} className="inset-panel flex gap-3 rounded-2xl p-3 text-sm">
              <span className={cn("grid size-9 shrink-0 place-items-center rounded-full", s.ok ? "bg-sky-soft text-sky-dark" : "bg-brand-soft text-brand-dark")}><Icon size={16} aria-hidden /></span>
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-x-2 font-semibold">{titleOf(s)} {s.ok ? <Check size={15} aria-label="Worked" className="text-leaf-dark" /> : <X size={15} aria-label="Did not work" className="text-red-700" />}</p>
                <p className="text-xs text-muted">{s.type !== "RULE" && `${s.name}, `}{seconds(s.ms)}{s.tokensIn + s.tokensOut > 0 && `, ${s.tokensIn} tokens in, ${s.tokensOut} out`}</p>
                <details className="mt-1"><summary className="cursor-pointer text-xs font-semibold text-brand">Details</summary>{([["In", s.input], ["Out", s.output]] as const).map(([label, value]) => value != null && <div key={label} className="mt-2"><p className="text-xs text-muted">{label}</p><pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-xl bg-navy/5 p-2 text-xs">{JSON.stringify(value, null, 2)}</pre></div>)}</details>
              </div>
            </li>
          );
        })}</ol>
        {run.status === "RUNNING" ? <Empty>The AI is still working…</Empty> : <p className="mt-4 text-xs text-muted">{seconds(run.ms)} in total, {run.modelCalls} requests to models, {run.toolCalls} tools, {run.tokensIn + run.tokensOut} tokens</p>}
      </>}
    </Modal>
  );
}
