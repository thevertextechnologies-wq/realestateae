/**
 * The voice of live calls: one private ElevenLabs agent that hears, thinks and speaks.
 * It is made by itself and holds no client data; what it needs for a call is given to it for that call only.
 */
import { createHash } from "node:crypto";
import { VOICES } from "./voice";

const API = "https://api.elevenlabs.io/v1/convai", NAME = "Real estate CRM calls";
/** Longer calls cost a lot, and a person should take over. */
export const MAX_CALL_SECONDS = 600;
export type LiveTool = { name: string; description: string; parameters: object };
/** Why there is no voice. The user reads this. */
export class NoVoice extends Error {}

async function api<T>(path: string, method = "GET", body?: object): Promise<T> {
  const res = await fetch(`${API}${path}`, { method, headers: { "xi-api-key": process.env.ELEVENLABS_API_KEY ?? "", "content-type": "application/json" }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(12_000) }).catch(() => null);
  if (!res) throw new NoVoice("The voice service did not answer");
  if (res.ok) return (await res.json().catch(() => ({}))) as T;
  const detail = ((await res.json().catch(() => null)) as { detail?: { message?: string } } | null)?.detail?.message;
  throw new NoVoice(`The voice service refused (${res.status})${detail ? `: ${detail.slice(0, 200)}` : ""}`);
}

type Schema = { type?: string; description?: string; enum?: string[]; items?: Schema; properties?: Record<string, Schema>; required?: string[] };
/** The service wants a description for every value, and knows fewer rules than JSON Schema. The CRM checks the values itself. */
const plain = (s: Schema, name: string): object => s.type === "object" ? { type: "object", properties: Object.fromEntries(Object.entries(s.properties ?? {}).map(([k, v]) => [k, plain(v, k)])), required: s.required ?? [] }
  : s.type === "array" ? { type: "array", description: s.description ?? name, items: plain(s.items ?? {}, name) }
  : { type: s.type ?? "string", description: s.description ?? name.replaceAll("_", " "), ...(s.enum ? { enum: s.enum } : {}) };

export const callAgent = (tools: LiveTool[]) => ({
  name: NAME,
  conversation_config: {
    agent: {
      // Filled in for each call. Overriding the first message itself is refused there, even when it is allowed.
      first_message: "{{greeting}}", language: "en", dynamic_variables: { dynamic_variable_placeholders: { greeting: "Hello, how can I help you?" } },
      prompt: {
        prompt: "You are a property assistant in Dubai.", llm: "gemini-3.5-flash", temperature: 0.3,
        tools: tools.map((t) => ({ type: "client", name: t.name, description: t.description, parameters: plain(t.parameters as Schema, t.name), expects_response: true, response_timeout_secs: 15 }) as object).concat({ type: "system", name: "end_call", description: "Hang up. Use it after you both said goodbye, or when nobody is there.", params: { system_tool_type: "end_call" } }),
      },
    },
    tts: { voice_id: VOICES["Calm female"], agent_output_audio_format: "pcm_16000" },
    asr: { user_input_audio_format: "pcm_16000" },
    turn: { turn_timeout: 8, silence_end_call_timeout: 40 },
    conversation: { max_duration_seconds: MAX_CALL_SECONDS, client_events: ["conversation_initiation_metadata", "ping", "audio", "interruption", "user_transcript", "agent_response", "agent_response_correction", "client_tool_call", "client_error"] },
  },
  platform_settings: {
    auth: { enable_auth: true },
    // The CRM keeps the conversation, so the service should not.
    privacy: { record_voice: false, retention_days: 1 },
    overrides: { conversation_config_override: { agent: { prompt: { prompt: true } }, tts: { voice_id: true } } },
    data_collection: { facts: { type: "string", description: "Lasting facts about the client that matter for finding a property (such as family size, budget, move-in date, cash or mortgage, what they decided), in English, separated by semicolons. Nothing about health, religion or documents. Empty when there are none." } },
  },
});

const ready = new Map<string, Promise<string>>();
/** Finds the agent with this name, brings it up to date or makes it. */
export function agentId(wanted: { name: string }) {
  const { name } = wanted, tag = `v-${createHash("sha256").update(JSON.stringify(wanted)).digest("hex").slice(0, 12)}`;
  const now = ready.get(tag) ?? (async () => {
    const { agents } = await api<{ agents: { agent_id: string; name: string; tags: string[] }[] }>(`/agents?search=${encodeURIComponent(name)}&page_size=30`);
    const old = agents.find((a) => a.name === name);
    if (old?.tags.includes(tag)) return old.agent_id;
    if (old) await api(`/agents/${old.agent_id}`, "PATCH", { ...wanted, tags: [tag] });
    const id = old?.agent_id ?? (await api<{ agent_id: string }>("/agents/create", "POST", { ...wanted, tags: [tag] })).agent_id;
    // New settings are not known everywhere at once.
    await new Promise((done) => setTimeout(done, 9000));
    return id;
  })().catch((e) => { ready.delete(tag); throw e; });
  ready.set(tag, now);
  return now;
}
/** A link for one conversation, valid for some minutes. */
export const signedUrl = async (agent: { name: string }) => (await api<{ signed_url: string }>(`/conversation/get-signed-url?agent_id=${await agentId(agent)}`)).signed_url;
export const forget = (conversationId: string) => api(`/conversations/${conversationId}`, "DELETE").catch(() => {});

type Ended = { status: string; analysis?: { transcript_summary?: string; data_collection_results?: Record<string, { value?: unknown }> } | null };
/** The service's own summary of a finished conversation. Then everything about it is deleted there. */
export async function takeSummary(conversationId: string, wait = 3000): Promise<{ summary: string; facts: string[] }> {
  let found: Ended | null = null;
  try {
    for (let i = 0; i < 10; i++) {
      await new Promise((done) => setTimeout(done, wait));
      found = await api<Ended>(`/conversations/${conversationId}`);
      if (found.status === "done" || found.status === "failed") break;
    }
  } catch { /* The conversation itself is already saved in the CRM. */ }
  await forget(conversationId);
  const facts = found?.analysis?.data_collection_results?.facts?.value;
  return { summary: found?.analysis?.transcript_summary?.trim().slice(0, 1500) ?? "", facts: typeof facts === "string" ? facts.split(";").map((f) => f.trim()).filter((f) => f.length > 3 && !/^(none|n\/a|null|empty)\.?$/i.test(f)).slice(0, 8) : [] };
}
