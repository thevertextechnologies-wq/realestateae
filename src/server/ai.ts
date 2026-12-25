/** Talks to the language models of OpenRouter and Groq, and keeps personal details away from them. */
import type { Assistant } from "@/lib/types";
import type { Run } from "./ai-log";
import { askAgent } from "./text-agent";

/**
 * Free models that can use tools, tried in this order. Set OPENROUTER_MODEL to use another one.
 * Do not add scaledown/toolcall: it only calls tools and never writes a message.
 */
const FREE_MODELS = ["google/gemma-4-31b-it:free", "z-ai/glm-5.3:free"];
/** Free, but it often needs minutes. */
const SLOW_MODEL = "recursive/flint-v1.1:free";
/** Answers in seconds and is never busy, but each answer costs a little of the ElevenLabs plan, so free models are asked first. */
const AGENT = "elevenlabs/gemini-3.5-flash";
/** Groq is free too and answers within seconds. With its key it is asked first, and OpenRouter when it is busy. */
const GROQ = "groq/";
const GROQ_MODEL = `${GROQ}openai/gpt-oss-120b`;
const models = () => [
  ...(process.env.OPENROUTER_API_KEY && process.env.OPENROUTER_MODEL ? [process.env.OPENROUTER_MODEL] : []),
  ...(process.env.GROQ_API_KEY ? [GROQ_MODEL] : []),
  ...(process.env.OPENROUTER_API_KEY && !process.env.OPENROUTER_MODEL ? FREE_MODELS : []),
  ...(process.env.ELEVENLABS_API_KEY && process.env.ELEVENLABS_TEXT !== "off" ? [AGENT] : []),
  ...(process.env.OPENROUTER_API_KEY && !process.env.OPENROUTER_MODEL ? [SLOW_MODEL] : []),
];
export const aiReady = () => models().length > 0;
export type ToolCall = { id: string; type: "function"; function: { name: string; arguments: string } };
export type Turn = { role: "system" | "user" | "assistant"; content: string | null; tool_calls?: ToolCall[] } | { role: "tool"; tool_call_id: string; content: string };
type Answer = { choices?: { finish_reason?: string; message?: { content?: string | null; tool_calls?: ToolCall[] } }[]; usage?: { prompt_tokens?: number; completion_tokens?: number }; error?: { message?: string; metadata?: { raw?: string } } } | null;

/** Busy models are left alone for a while, so the next client does not wait for them again. */
const restUntil = new Map<string, number>();
const rest = (model: string, seconds: number) => restUntil.set(model, Date.now() + seconds * 1000);
/** Why no model answered. The person who takes over reads this. */
export class AiDown extends Error {}
/** The AI only paused because it did not work. With the next message it tries again. */
export const wasDown = (handover: string | null) => /^the (AI (is (busy|not set up)|took too long|stopped working|account)|free AI messages)/.test(handover ?? "");

type Good = { text: string; calls: ToolCall[] };
/** After this long without an answer, the next model starts too, up to three at once, and the first good answer wins. */
export const patience = { ms: 5000 };

async function ask(model: string, messages: Turn[], tools: object[], run: Run, end: number, won: AbortSignal): Promise<Good | AiDown | null> {
  const began = Date.now(), input = { messages: messages.length };
  if (model === AGENT) try {
    const answer = await askAgent(messages, tools as Parameters<typeof askAgent>[1], AbortSignal.any([won, AbortSignal.timeout(Math.max(1000, Math.min(end - began, 40_000)))]));
    const ok = !!answer.text || answer.calls.length > 0;
    await run.step({ type: "MODEL", name: model, ok, ms: Date.now() - began, input, output: { text: answer.text, tools: answer.calls.map((c) => c.function.name) } });
    if (ok) return answer;
    rest(model, 60);
    return null;
  } catch (e) {
    const problem = won.aborted ? "another model was faster" : e instanceof Error ? e.message.slice(0, 300) : "error";
    await run.step({ type: "MODEL", name: model, ok: false, ms: Date.now() - began, input, output: { problem } });
    // Without credits it does not work for the rest of the month.
    if (!won.aborted) rest(model, /quota|credit|401|402/i.test(problem) ? 3600 : 60);
    return null;
  }
  let status = 0, problem = "", data: Answer = null;
  try {
    const groq = model.startsWith(GROQ);
    const res = await fetch(groq ? "https://api.groq.com/openai/v1/chat/completions" : "https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      signal: AbortSignal.any([won, AbortSignal.timeout(Math.max(1000, Math.min(end - began, 100_000)))]),
      headers: { authorization: `Bearer ${groq ? process.env.GROQ_API_KEY : process.env.OPENROUTER_API_KEY}`, "content-type": "application/json" },
      body: JSON.stringify({
        model: groq ? model.slice(GROQ.length) : model, messages, temperature: 0.2,
        ...(tools.length ? { tools } : {}),
        // Groq counts the longest possible answer against its limit per minute.
        ...(groq ? { max_completion_tokens: 1200, reasoning_effort: "low", include_reasoning: false }
          // Only providers that neither keep nor train on what they receive.
          : { max_tokens: 3000, reasoning: { effort: "low", exclude: true }, provider: { data_collection: "deny" } }),
      }),
    });
    status = res.status;
    data = (await res.json()) as Answer;
    problem = data?.error ? (data.error.metadata?.raw ?? data.error.message ?? "error") : "";
  } catch (e) { problem = won.aborted ? "another model was faster" : e instanceof Error && e.name === "TimeoutError" ? "no answer in time" : "no connection"; }
  const choice = data?.choices?.[0], calls = choice?.message?.tool_calls ?? [];
  const text = (choice?.message?.content ?? "").replace(/<think>[\s\S]*?<\/think>/g, "").trim();
  const ok = !problem && (!!text || calls.length > 0);
  await run.step({
    type: "MODEL", name: model, ok, ms: Date.now() - began, tokensIn: data?.usage?.prompt_tokens, tokensOut: data?.usage?.completion_tokens,
    input, output: ok ? { text, tools: calls.map((c) => c.function.name) } : { ...(status ? { status } : {}), problem: (problem || `empty answer (${choice?.finish_reason ?? "no choice"})`).slice(0, 300) },
  });
  if (ok) return { text, calls };
  // The other service may still work.
  const only = models().every((m) => m === SLOW_MODEL || FREE_MODELS.includes(m) || m === process.env.OPENROUTER_MODEL) || models().length === 1;
  if (only && /per-day/i.test(problem)) return new AiDown("the free AI messages for today are used up");
  if (only && (status === 401 || status === 402)) return new AiDown("the AI account does not work");
  if (!won.aborted) rest(model, [401, 402, 404].includes(status) || /per-day/i.test(problem) ? 600 : 60);
  return null;
}

/** One answer from the first model that can give it. Every try is logged. */
export async function complete(messages: Turn[], tools: object[], run: Run, end: number): Promise<Good> {
  const all = models();
  const resting = (m: string) => Math.max(0, (restUntil.get(m) ?? 0) - Date.now());
  const order = [...all].sort((a, b) => resting(a) - resting(b)), queue = [...order, "pause", ...order];
  const running = new Map<string, Promise<{ model: string; result: Good | AiDown | null }>>(), winner = new AbortController();
  try {
    while (queue.length || running.size) {
      if (Date.now() > end - 5000 && !running.size) throw new AiDown("the AI took too long");
      if (queue[0] === "pause") {
        // Everyone was asked once. Wait for who is still thinking, then a moment, then ask again.
        if (!running.size) { queue.shift(); await new Promise((done) => setTimeout(done, 3000)); continue; }
      } else if (queue.length && running.size < 3) {
        const model = queue.shift()!;
        running.set(model, ask(model, messages, tools, run, end, winner.signal).then((result) => ({ model, result })));
      }
      let timer: ReturnType<typeof setTimeout> | undefined;
      const slow = new Promise<null>((done) => { timer = setTimeout(done, patience.ms, null); });
      const first = await Promise.race([...running.values(), slow]);
      clearTimeout(timer);
      if (!first) continue;
      running.delete(first.model);
      if (first.result instanceof AiDown) throw first.result;
      if (first.result) return first.result;
    }
  } finally { winner.abort(); }
  throw new AiDown(Date.now() > end - 5000 ? "the AI took too long" : "the AI is busy at the moment");
}

/** The AI service never gets names, phone numbers or emails. */
export function redact(text: string, names: string[]) {
  let out = text.replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "[email]")
    // At least 9 digits, so a date such as 2027-01-14 stays.
    .replace(/\+?\d[\d\s()-]{7,}\d/g, (n) => (n.replace(/\D/g, "").length >= 9 ? "[number]" : n));
  for (const name of names.flatMap((n) => [n, ...n.split(/\s+/)]).filter((n) => n.length > 2).sort((a, b) => b.length - a.length)) {
    out = out.replace(new RegExp(`(?<![\\p{L}])${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}])`, "giu"), "[client]");
  }
  return out;
}

export function triggerWord(text: string, assistant: Assistant) {
  const plain = (s: string) => ` ${s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;
  return assistant.handoverWords.split(",").map((w) => w.trim()).filter(Boolean).find((w) => plain(text).includes(plain(w)));
}

/** Large numbers in a text, such as prices: "2,450,000", "2.45M" and "900K" are all understood. */
const bigNumbers = (text: string) => [...text.matchAll(/(\d[\d,]*(?:\.\d+)?)\s*(million|mn|m|thousand|k)?(?![\p{L}\d])/giu)]
  .map(([, n, unit]) => Math.round(Number(n.replaceAll(",", "")) * (/^m/i.test(unit ?? "") ? 1e6 : unit ? 1e3 : 1))).filter((n) => n >= 10_000);
/** A price in the answer that is in none of the sources. Free models sometimes invent one. */
export function inventedNumber(reply: string, sources: string) {
  const known = bigNumbers(sources);
  return bigNumbers(reply).find((n) => !known.some((k) => Math.abs(k - n) <= k * 0.005));
}
