/**
 * Written answers from the ElevenLabs agent service, for when the free language models are busy.
 * Each question is one short conversation, which is deleted there afterwards.
 */
import type { ToolCall, Turn } from "./ai";
import { forget, NoVoice, signedUrl } from "./voice-agent";

const agent = {
  name: "Real estate CRM texts",
  conversation_config: {
    agent: { first_message: "", language: "en", prompt: { prompt: "You are a property assistant in Dubai.", llm: "gemini-3.5-flash", temperature: 0.2 } },
    conversation: { text_only: true, max_duration_seconds: 90, client_events: ["conversation_initiation_metadata", "ping", "agent_response", "client_error"] },
  },
  platform_settings: { auth: { enable_auth: true }, privacy: { record_voice: false, retention_days: 1 }, overrides: { conversation_config_override: { agent: { prompt: { prompt: true } } } } },
};
type Tool = { function: { name: string; description: string; parameters: object } };

/** The service has fixed tools, so the CRM's own ones are described in the prompt and asked for with JSON. */
export function promptOf(messages: Turn[], tools: Tool[]) {
  const [system, ...rest] = messages, last = rest.at(-1), question = last?.role === "user" ? (last.content ?? "") : "[From the CRM] Go on with the results above.";
  const before = (last?.role === "user" ? rest.slice(0, -1) : rest).map((m) => m.role === "tool" ? `TOOL RESULT: ${m.content}` : `${m.role === "user" ? "CLIENT" : "YOU"}: ${m.content ?? ""}${"tool_calls" in m && m.tool_calls ? m.tool_calls.map((c) => ` [used ${c.function.name} ${c.function.arguments}]`).join("") : ""}`);
  const how = tools.length ? `Tools you can use:\n${tools.map((t) => `- ${t.function.name}: ${t.function.description} Arguments: ${JSON.stringify(t.function.parameters)}`).join("\n")}\nTo use tools, answer with nothing but JSON: {"tools":[{"name":"...","arguments":{...}}]}. Otherwise answer with only the message itself, as plain text.` : "";
  // Double braces are placeholders there.
  return { prompt: [system.content, how, before.length ? `The conversation so far:\n${before.join("\n")}` : ""].filter(Boolean).join("\n\n").replace(/\{(?=\{)/g, "{ ").replace(/\}(?=\})/g, "} "), question };
}
export function answerOf(raw: string): { text: string; calls: ToolCall[] } {
  const text = raw.trim(), json = text.replace(/^```(?:json)?\s*|\s*```$/g, "");
  if (json.startsWith("{") && json.includes('"tools"')) try {
    const { tools } = JSON.parse(json) as { tools: { name: string; arguments?: object }[] };
    return { text: "", calls: tools.map((t, i) => ({ id: `call_${i}`, type: "function", function: { name: String(t.name), arguments: JSON.stringify(t.arguments ?? {}) } })) };
  } catch { /* Then it is not a message for a client either, which the caller notices. */ }
  return { text, calls: [] };
}

export async function askAgent(messages: Turn[], tools: Tool[], signal: AbortSignal) {
  const { prompt, question } = promptOf(messages, tools), socket = new WebSocket(await signedUrl(agent));
  let conversation = "";
  try {
    return answerOf(await new Promise<string>((done, fail) => {
      const stop = () => fail(new NoVoice("no answer in time"));
      if (signal.aborted) return stop();
      signal.addEventListener("abort", stop, { once: true });
      const tell = (o: object) => socket.send(JSON.stringify(o));
      socket.onopen = () => tell({ type: "conversation_initiation_client_data", conversation_config_override: { agent: { prompt: { prompt } } } });
      socket.onerror = () => fail(new NoVoice("no connection"));
      socket.onclose = (e) => fail(new NoVoice(e.reason || "the connection ended"));
      socket.onmessage = (e) => {
        const m = JSON.parse(String(e.data)) as { type: string; ping_event?: { event_id: number }; conversation_initiation_metadata_event?: { conversation_id: string }; agent_response_event?: { agent_response: string } };
        if (m.type === "ping") tell({ type: "pong", event_id: m.ping_event!.event_id });
        if (m.type === "conversation_initiation_metadata") { conversation = m.conversation_initiation_metadata_event!.conversation_id; tell({ type: "user_message", text: question || "Hello" }); }
        if (m.type === "agent_response" && m.agent_response_event?.agent_response.trim()) done(m.agent_response_event.agent_response);
      };
    }));
  } finally {
    socket.close();
    // It can only be deleted once it has ended there.
    if (conversation) setTimeout(() => void forget(conversation), 8000);
  }
}
