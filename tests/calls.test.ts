/** Live calls without a phone and without the voice service. Same database rules as api.test.ts. */
import { execSync } from "node:child_process";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { after, before, beforeEach, test } from "node:test";
import type { User } from "../src/generated/prisma/client";

const url = process.env.TEST_DATABASE_URL ?? "";
if (!/@(localhost|127\.0\.0\.1)[:/]/.test(url)) throw new Error("TEST_DATABASE_URL must be a local database: the tests delete everything in it");
process.env.ELEVENLABS_TEXT = "off"; process.env.DATABASE_URL = process.env.DIRECT_URL = url; process.env.OPENROUTER_API_KEY = "test"; process.env.ELEVENLABS_API_KEY = "test";

let db: typeof import("../src/server/db").db, actions: typeof import("../src/server/actions"), state: typeof import("../src/server/state"), link: typeof import("../src/server/whatsapp/link"), inbox: typeof import("../src/server/whatsapp/inbox"), calls: typeof import("../src/server/whatsapp/calls"), fu: typeof import("../src/server/follow-up"), agent: typeof import("../src/server/agent"), voip: typeof import("baileys-voip");
const u: Record<string, User> = {}, PHONE = "+971501112233";
const fresh = (who: string) => db.user.findUniqueOrThrow({ where: { id: u[who].id } });
const run = async (who: string, name: string, input: object) => actions.runAction(await fresh(who), name, input, () => {}) as Promise<string>;
const until = async (ok: () => unknown) => { for (let i = 0; i < 100; i++) { if (await ok()) return; await new Promise((d) => setTimeout(d, 50)); } throw new Error("took too long"); };

// ---------- The voice service ----------
type Sent = { type?: string; user_audio_chunk?: string; client_tool_result?: string; [k: string]: unknown };
class Voice {
  static OPEN = 1; static last: Voice; static script: (v: Voice) => void = () => {};
  readyState = 1; bufferedAmount = 0; sent: Sent[] = [];
  onopen?: () => void; onclose?: (e: { code: number; reason: string }) => void; onerror?: () => void; onmessage?: (e: { data: string }) => void;
  constructor(public url: string) { Voice.last = this; setTimeout(() => { this.onopen?.(); Voice.script(this); }, 5); }
  send(text: string) { this.sent.push(JSON.parse(text)); }
  say(o: object) { this.onmessage?.({ data: JSON.stringify(o) }); }
  close(code = 1000, reason = "") { if (this.readyState === 3) return; this.readyState = 3; this.onclose?.({ code, reason }); }
}
const hello = (v: Voice) => { v.say({ type: "conversation_initiation_metadata", conversation_initiation_metadata_event: { conversation_id: "conv" } }); v.say({ type: "agent_response", agent_response_event: { agent_response: "Hello, I am the AI assistant" } }); v.say({ type: "audio", audio_event: { event_id: 1, audio_base_64: Buffer.alloc(3000, 1).toString("base64") } }); };
const client = (v: Voice, text: string) => v.say({ type: "user_transcript", user_transcription_event: { user_transcript: text } });
const uses = (v: Voice, tool_name: string, parameters: object) => v.say({ type: "client_tool_call", client_tool_call: { tool_name, tool_call_id: "t", parameters } });
let deleted = 0, noVoice = false;

// ---------- The phone ----------
class FakeCall extends EventEmitter {
  status = "active"; state: object = { status: "active" }; frames = 0; hung = false; id = "c";
  receiver = { subscribe: () => new EventEmitter() };
  subscribe(player: { subscribe: (sink: object) => void }) { player.subscribe({ ready: () => this.status === "active", writeFrame: () => { this.frames++; } }); }
  stats = () => ({ audioFramesDelivered: 1, audioFramesConcealed: 0 });
  async hangup() { this.end({ by: "local" }); }
  go(status: string, more = {}) { this.status = status; this.state = { status, ...more }; this.emit("stateChange"); this.emit(status); }
  end(endReason: object) { if (this.status === "ended") return; this.hung = true; this.go("ended", { endReason }); }
}
class Manager extends EventEmitter {
  ringing = new Map<string, object>(); call = new FakeCall(); placed: string[] = []; accepted = 0;
  async place(jid: string) { this.placed.push(jid); return this.call; }
  ring(from = "971501112233@s.whatsapp.net") { const offer = { id: "o", isGroup: false, callerPn: from, caller: from, from, accept: async () => { this.accepted++; return this.call; } }; this.ringing.set("o", offer); this.emit("incoming", offer); }
  async destroy() {}
}
let desk: ReturnType<typeof calls.callDesk>, phone: Manager, taken: string[] = [], missed: string[] = [];
const plug = (who: string) => { phone = new Manager(); taken = []; missed = []; desk = calls.callDesk(voip, () => {}); desk.attach({ userId: u[who].id, manager: phone as never, phoneOf: async (j) => `+${j!.split("@")[0]}`, taken: (id) => { taken.push(id); } }, (id) => missed.push(id)); };
const over = () => until(async () => (await db.call.count({ where: { state: { not: "DONE" } } })) === 0 && !desk.busy());

before(async () => { execSync("npx prisma migrate deploy", { stdio: "pipe", env: process.env });
  db = (await import("../src/server/db")).db; actions = await import("../src/server/actions"); state = await import("../src/server/state"); link = await import("../src/server/whatsapp/link"); inbox = await import("../src/server/whatsapp/inbox"); calls = await import("../src/server/whatsapp/calls"); fu = await import("../src/server/follow-up"); agent = await import("../src/server/agent"); voip = await import("baileys-voip");
  globalThis.WebSocket = Voice as never;
  const later = setTimeout;
  globalThis.setTimeout = ((fn: () => void, ms?: number, ...rest: []) => later(fn, ms === 3000 || ms === 9000 ? 1 : ms, ...rest)) as never;
});
beforeEach(async () => {
  deleted = 0; noVoice = false; Voice.script = hello;
  globalThis.fetch = (async (path: string, init: { method?: string }) => {
    if (noVoice) return Response.json({ detail: { message: "quota" } }, { status: 401 });
    if (init?.method === "DELETE") { deleted++; return Response.json({}); }
    if (path.includes("signed-url")) return Response.json({ signed_url: "wss://voice" });
    if (path.includes("/conversations/")) return Response.json({ status: "done", analysis: { transcript_summary: "They talked about Marina.", data_collection_results: { facts: { value: "Moves in May; pays cash" } } } });
    return Response.json({ agents: [], agent_id: "a" });
  }) as never;
  await db.$executeRawUnsafe(`TRUNCATE "Company", "RateLimit", "WhatsAppServer" CASCADE`);
  const assistant = { name: "Vera", greeting: "Hi", languages: ["English"], hoursFrom: "09:00", hoursTo: "18:00", when: "ALWAYS", handoverWords: "discount", mayBookViewings: true, maySendListings: true, voice: "", knowledge: [], instructions: "" };
  const company = await db.company.create({ data: { name: "a", assistant } });
  for (const [key, role] of [["owner", "OWNER"], ["agent", "AGENT"], ["agent2", "AGENT"]] as const) u[key] = await db.user.create({ data: { companyId: company.id, name: `${key} Person`, email: `${key}@call.test`, passwordHash: "x", mustChangePassword: false, role } });
  await run("agent", "addClient", { name: "Layla Nasser", phone: PHONE, email: "", kind: "BUYER", nationality: "", language: "English", agentId: u.agent.id, notes: "", optIn: false });
  await run("agent", "linkWhatsApp", { confirm: true }); await link.linked(u.agent.id, "971500000001");
  await run("agent", "setMyAi", { aiMode: "AUTO", aiLive: true, aiRingSeconds: 5 }); await link.holdLease("test");
  await db.user.updateMany({ data: { aiRingSeconds: 0 } });
  await inbox.saveArrived(u.agent.id, { phone: PHONE, name: "", waId: "W1", fromMe: false, body: "Hello, I am Layla", at: new Date() });
  plug("agent");
});
after(() => db.$disconnect());
const theClient = () => db.client.findFirstOrThrow({ where: { phone: PHONE } });

test("the AI picks up, looks things up, saves the talk and tells nobody else", async () => {
  Voice.script = async (v) => {
    hello(v); client(v, "I want a flat, and a discount");
    uses(v, "hand_over", { reason: "Wants a discount, call at 5" });
    await until(() => v.sent.some((s) => s.type === "client_tool_result")); v.close();
  };
  phone.ring(); await until(() => phone.accepted); await until(async () => (await db.call.count({ where: { state: "DONE" } })) === 1); await until(() => deleted);
  await until(async () => (await db.aiRun.findFirst())?.status === "HANDED_OVER");
  const [start] = Voice.last.sent as unknown as { conversation_config_override: { agent: { prompt: { prompt: string } } }; dynamic_variables: { greeting: string } }[], prompt = start.conversation_config_override.agent.prompt.prompt;
  assert.match(start.dynamic_variables.greeting, /AI assistant/); assert.ok(!/Layla|Nasser|112233/.test(prompt)); assert.ok(!prompt.includes("{{"));
  assert.ok(Voice.last.sent.some((s) => s.type === "contextual_update"));
  const call = await db.call.findFirstOrThrow(), chat = await db.chat.findFirstOrThrow();
  assert.deepEqual([call.direction, call.outcome, call.byAi, (call.transcript as object[]).length], ["IN", "ANSWERED", true, 2]);
  assert.match(call.summary, /They talked about Marina[\s\S]*To do: Wants a discount/);
  assert.equal((chat.memory as object[]).length, 2); assert.ok(chat.handover); assert.deepEqual(taken, ["o"]); assert.equal(missed.length, 0);
  assert.match((await db.task.findFirstOrThrow()).title, /^Call back client \.\.\.2233/);
  for (const who of ["owner", "agent2"]) assert.ok(!JSON.stringify(await state.loadState(await fresh(who))).includes("They talked about Marina"));
});
test("it leaves the call alone when it should", async () => {
  const quiet = async (why: string) => { await new Promise((d) => setTimeout(d, 250)); assert.equal(phone.accepted, 0, why); assert.equal(desk.busy(), 0); plug("agent"); };
  phone.ring("971509998877@s.whatsapp.net"); await quiet("a stranger");
  await run("agent", "setMyAi", { aiLive: false }); phone.ring(); await quiet("turned off");
  await run("agent", "setMyAi", { aiLive: true, aiMode: "SUGGEST" }); phone.ring(); await quiet("the AI only suggests");
  await run("agent", "setMyAi", { aiMode: "AUTO" }); await db.user.updateMany({ data: { aiRingSeconds: 1 } });
  phone.ring(); setTimeout(() => phone.ringing.clear(), 300); await new Promise((d) => setTimeout(d, 1100)); await quiet("the agent picked up first");
  noVoice = true; (await import("../src/server/voice-agent")); phone.ring(); await new Promise((d) => setTimeout(d, 1100));
  assert.equal(await db.call.count(), 0);
});
test("a call it cannot talk in becomes a missed call", async () => {
  await run("agent", "setMyAi", { aiCalls: true });
  Voice.script = (v) => v.close(1008, "no credits");
  phone.ring(); await until(() => missed.length);
  const [call] = await db.call.findMany();
  assert.deepEqual([call.outcome, call.byAi, phone.call.hung], ["MISSED", false, true]);
  assert.ok(!/AI|assistant/.test((await db.message.findUniqueOrThrow({ where: { id: missed[0] } })).body));
});
test("the AI calls when a person asks for it, and only then", async () => {
  const { id: clientId } = await theClient();
  await assert.rejects(run("agent2", "aiCall", { clientId, goal: "" }), /another agent/);
  await run("agent", "setMyAi", { aiLive: false }); await assert.rejects(run("agent", "aiCall", { clientId, goal: "" }), /Turn on live AI calls/); await run("agent", "setMyAi", { aiLive: true });
  await run("agent", "aiCall", { clientId, goal: "Offer a viewing" }); await assert.rejects(run("agent", "aiCall", { clientId, goal: "" }), /already calling/);
  Voice.script = async (v) => { hello(v); client(v, "Yes"); await new Promise((d) => setTimeout(d, 100)); v.close(); };
  await desk.work(); await over();
  const call = await db.call.findFirstOrThrow();
  assert.deepEqual([phone.placed, call.outcome, call.direction], [["971501112233@s.whatsapp.net"], "ANSWERED", "OUT"]);
  assert.match(JSON.stringify(Voice.last.sent[0]), /Offer a viewing/);
  await db.client.updateMany({ data: { noFollowUps: true } }); await assert.rejects(run("agent", "aiCall", { clientId, goal: "" }), /does not want/);
  await db.client.updateMany({ data: { noFollowUps: false } }); await db.message.deleteMany(); await db.chat.updateMany({ data: { clientWrote: false } });
  await assert.rejects(run("agent", "aiCall", { clientId, goal: "" }), /not agreed/);
});
test("no answer, ending a call, and what a stopped server left", async () => {
  const { id: clientId } = await theClient();
  phone.call.status = "ringing"; await run("agent", "aiCall", { clientId, goal: "" }); await desk.work(); await until(() => phone.placed.length);
  phone.call.end({ by: "peer", reason: "reject" }); await over();
  assert.match((await db.call.findFirstOrThrow()).summary, /declined/);
  plug("agent"); const id = await run("agent", "aiCall", { clientId, goal: "" });
  await assert.rejects(run("agent2", "aiCall", { clientId, goal: "" })); await assert.rejects(run("agent2", "endAiCall", { id }));
  assert.equal((await db.call.findUniqueOrThrow({ where: { id } })).state, "WAITING");
  await desk.work(); await until(async () => (await db.call.findUniqueOrThrow({ where: { id } })).state === "TALKING"); await until(() => phone.call.frames);
  await run("agent", "endAiCall", { id }); await desk.work(); await over(); assert.ok(phone.call.hung);
  const left = await run("agent", "aiCall", { clientId, goal: "" }); await db.call.update({ where: { id: left }, data: { state: "TALKING" } }); await desk.clean();
  assert.match((await db.call.findUniqueOrThrow({ where: { id: left } })).summary, /server stopped/);
  const old = await run("agent", "aiCall", { clientId, goal: "" }); await db.call.update({ where: { id: old }, data: { at: new Date(Date.now() - 11 * 60_000) } }); await desk.work();
  assert.equal((await db.call.findUniqueOrThrow({ where: { id: old } })).state, "DONE");
});
test("a pipeline lets the AI call, or makes a task when it cannot", async () => {
  const { id: clientId } = await theClient();
  const steps = [1, 2].map((n) => ({ id: `s${n}`, kind: "CALL", wait: 0, unit: "MINUTES", exact: false, text: "Ask about the viewing" }));
  const id = await run("agent", "savePipeline", { shared: false, name: "P", trigger: "MANUAL", prompt: "GOAL", hoursFrom: "00:00", hoursTo: "23:59", steps }); await run("agent", "setPipelineActive", { id, active: true });
  const leadId = await run("agent", "saveLead", { clientId, agentId: u.agent.id, source: "BAYUT", purpose: "SALE", area: "Dubai Marina", propertyType: "Apartment", beds: 2, budget: 2_000_000, listingId: null, followUpOn: null, notes: "" });
  await run("agent", "startFollowUp", { leadId, pipelineId: id });
  const f = await db.followUp.findFirstOrThrow(); await fu.runFollowUp(f.id, true);
  const call = await db.call.findFirstOrThrow(); assert.deepEqual([call.state, call.goal], ["WAITING", "Ask about the viewing\nGOAL"]);
  await db.call.updateMany({ data: { state: "DONE" } }); await run("agent", "setMyAi", { aiLive: false });
  await fu.runFollowUp(f.id, true);
  assert.match((await db.task.findFirstOrThrow()).title, /^Call this client/); assert.equal((await db.followUp.findFirstOrThrow()).status, "DONE");
});
test("messages do not talk about AI, and a direct question goes to the agent", () => {
  for (const t of ["As an AI, I cannot call", "I am the virtual assistant of Omar", "I am an AI assistant"]) assert.ok(agent.talksAboutAi(t), t);
  for (const t of ["We are happy to help you in Dubai Marina", "The maid's room is next to the kitchen"]) assert.ok(!agent.talksAboutAi(t), t);
  for (const t of ["Are you a bot?", "is this AI", "am I talking to a real person?", "kya ye bot hai", "هل أنت روبوت؟"]) assert.ok(agent.asksWhoWrites(t), t);
  for (const t of ["Is this available?", "Are you free tomorrow?", "Is this flat in JVC?", "كم السعر؟"]) assert.ok(!agent.asksWhoWrites(t), t);
});
