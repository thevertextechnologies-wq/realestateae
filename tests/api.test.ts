/** Runs against an empty throwaway database: TEST_DATABASE_URL=postgresql://... npm test */
import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { execSync } from "node:child_process";
import type { User } from "../src/generated/prisma/client";
import type { Assistant, Database } from "../src/lib/types";

const url = process.env.TEST_DATABASE_URL ?? "";
if (!/@(localhost|127\.0\.0\.1)[:/]/.test(url)) throw new Error("TEST_DATABASE_URL must be a local database: the tests delete everything in it");
process.env.DATABASE_URL = process.env.DIRECT_URL = url;
process.env.OPENROUTER_API_KEY = process.env.ELEVENLABS_API_KEY = "test";

let s: { db: typeof import("../src/server/db").db; runAction: typeof import("../src/server/actions").runAction; loadState: typeof import("../src/server/state").loadState; loadMessages: typeof import("../src/server/state").loadMessages; ai: typeof import("../src/server/ai"); log: typeof import("../src/server/ai-log"); answer: typeof import("../src/server/answer") };
const u: Record<string, User> = {};
const jobs: Promise<unknown>[] = [];
const run = (who: string, name: string, input: object) => s.runAction(u[who], name, input, (work) => jobs.push(work())) as Promise<string>;
const state = (who: string): Promise<Database> => s.loadState(u[who]);
const settled = async () => { await Promise.all(jobs.splice(0)); };
type Reply = string | { tool: string; with: object } | number;
/** Plays OpenRouter (one reply after another, the last one again) and ElevenLabs. */
const says = (...replies: Reply[]) => {
  sent = ""; asked = 0;
  globalThis.fetch = (async (url: string, init: { body: string }) => {
    if (url.includes("speech-to-text")) return heard ? Response.json({ text: (init.body as unknown as FormData).get("language_code") ? "اردو" : heard, language_code: spokenIn }) : new Response("{}", { status: 500 });
    if (url.includes("text-to-speech")) return voiceWorks ? new Response(new Uint8Array(900), { headers: { "character-cost": "5" } }) : Response.json({ detail: { message: "quota_exceeded" } }, { status: 401 });
    sent += init.body; lastBody = init.body;
    const reply = replies[Math.min(asked++, replies.length - 1)];
    if (typeof reply === "number") return Response.json({ error: { message: "busy" } }, { status: reply });
    return Response.json({ usage: { prompt_tokens: 10, completion_tokens: 2 }, choices: [{ message: typeof reply === "string" ? { content: reply } : { content: null, tool_calls: [{ id: "c" + asked, type: "function", function: { name: reply.tool, arguments: JSON.stringify(reply.with) } }] } }] });
  }) as unknown as typeof fetch;
};
let spokenIn = "eng", heard = "", voiceWorks = true, lastBody = "", asked = 0;
let sent = "", n = 0;
const phone = () => `+97150${String(1_000_000 + ++n)}`;
const client = (agentId: string, extra = {}) => ({ name: "Layla Nasser", phone: phone(), email: "", kind: "BUYER", nationality: "", language: "English", agentId, notes: "private", optIn: true, ...extra });
const lead = (clientId: string, agentId: string, extra = {}) => ({ clientId, agentId, source: "BAYUT", purpose: "SALE", area: "Dubai Marina", propertyType: "Apartment", beds: 2, budget: 2_000_000, listingId: null, followUpOn: null, notes: "", ...extra });
const listing = (agentId: string, extra = {}) => ({ title: "Marina view home", purpose: "SALE", propertyType: "Apartment", area: "Dubai Marina", building: "Tower A", beds: 2, baths: 2, sizeSqft: 1200, price: 2_000_000, offPlan: false, handover: "", permitNumber: "71000", permitExpiry: "2099-01-01", agentId, ownerId: null, description: "", ...extra });
const assistant: Assistant = { name: "Vera", instructions: "", greeting: "Hello {name}", languages: ["English"], hoursFrom: "09:00", hoursTo: "18:00", when: "ALWAYS", handoverWords: "best price", mayBookViewings: true, maySendListings: true, voice: "", knowledge: [] };

before(async () => {
  (await import("../src/server/agent")).catalog.max = 0;
  execSync("npx prisma migrate deploy", { stdio: "pipe", env: process.env });
  s = { ...(await import("../src/server/db")), ...(await import("../src/server/actions")), ...(await import("../src/server/state")), ai: await import("../src/server/ai"), log: await import("../src/server/ai-log"), answer: await import("../src/server/answer") };
});
beforeEach(async () => {
  await s.db.$executeRawUnsafe(`TRUNCATE "Company", "RateLimit" CASCADE`);
  for (const name of ["a", "b"]) {
    const company = await s.db.company.create({ data: { name, assistant } });
    for (const [key, role] of [["owner", "OWNER"], ["manager", "MANAGER"], ["agent", "AGENT"], ["agent2", "AGENT"], ["coordinator", "COORDINATOR"], ["accountant", "ACCOUNTANT"]] as const)
      u[name === "a" ? key : `other-${key}`] = await s.db.user.create({ data: { companyId: company.id, name: `${key} person`, email: `${key}@${name}.test`, passwordHash: "secret-hash", mustChangePassword: false, role } });
  }
});
after(() => s.db.$disconnect());

test("nothing crosses to another company, and no password hash leaves the server", async () => {
  const c = await run("owner", "addClient", client(u.owner.id));
  const l = await run("owner", "saveListing", listing(u.owner.id));
  assert.equal((await state("other-owner")).clients.length + (await state("other-owner")).listings.length, 0);
  await assert.rejects(run("other-owner", "updateClient", { ...client(u["other-owner"].id), id: c }), /no longer exists/);
  await assert.rejects(run("other-owner", "publishListing", { id: l, portals: ["BAYUT"] }), /no longer exists/);
  await assert.rejects(run("owner", "addClient", client(u["other-agent"].id)), /no longer exists/);
  await assert.rejects(run("other-owner", "resetPassword", { id: u.agent.id, password: "Quiet-Harbor-27" }), /no longer exists/);
  assert.ok(!JSON.stringify(await state("owner")).includes("secret-hash"));
});
test("agents see and change only their own records", async () => {
  const c = await run("agent", "addClient", client(u.agent.id));
  const l = await run("agent", "saveLead", lead(c, u.agent.id));
  assert.equal((await state("agent2")).clients.length, 0);
  assert.equal((await state("agent2")).leads.length, 0);
  assert.equal((await state("owner")).leads.length, 1);
  await assert.rejects(run("agent2", "moveLead", { id: l, stage: "WON" }), /another agent/);
  await assert.rejects(run("agent2", "saveLead", lead(c, u.agent2.id)), /another agent/);
  await assert.rejects(run("agent2", "openChat", { clientId: c }), /another agent/);
  await assert.rejects(run("agent", "addClient", client(u.agent2.id)), /another agent/);
});
test("roles", async () => {
  const c = await run("agent", "addClient", client(u.agent.id));
  await run("agent", "saveLead", lead(c, u.agent.id, { notes: "lead note" }));
  const seen = await state("accountant");
  assert.equal(seen.clients[0].phone, "");
  assert.ok(!JSON.stringify(seen).includes("lead note") && !JSON.stringify(seen).includes("private"));
  assert.equal((await state("coordinator")).deals.length, 0);
  for (const [who, name, input] of [["accountant", "addClient", client(u.accountant.id)], ["coordinator", "saveLead", lead(c, u.agent.id)], ["agent", "saveCompany", { name: "x", orn: "", trn: "", phone: "", address: "", permitWarningDays: 5, defaultCommission: 2, defaultAgentShare: 5 }], ["manager", "saveCompany", { name: "x", orn: "", trn: "", phone: "", address: "", permitWarningDays: 5, defaultCommission: 2, defaultAgentShare: 5 }], ["agent", "saveAssistant", assistant], ["agent", "resetPassword", { id: u.owner.id, password: "Quiet-Harbor-27" }], ["manager", "resetPassword", { id: u.owner.id, password: "Quiet-Harbor-27" }], ["manager", "deactivateUser", { id: u.owner.id, handTo: u.agent.id }]] as [string, string, object][])
    await assert.rejects(run(who, name, input), /does not allow|Only the owner/, `${who} ${name}`);
  const person = { name: "New Person", email: "n@a.test", phone: phone(), role: "MANAGER", jobTitle: "", brn: "", brnExpiry: "", password: "Quiet-Harbor-27" };
  await assert.rejects(run("manager", "saveUser", person), /Only the owner/);
  await run("manager", "saveUser", { ...person, role: "AGENT" });
  await assert.rejects(run("owner", "saveUser", { ...person, email: "N@A.test" }), /already uses/);
  await assert.rejects(run("owner", "saveUser", { ...person, id: u.owner.id, email: "owner@a.test" }), /own role/);
});
test("client phone numbers are cleaned and unique, also when sent twice at once", async () => {
  await assert.rejects(run("owner", "addClient", client(u.owner.id, { phone: "123" })), /country code/);
  const both = await Promise.allSettled([run("agent", "addClient", client(u.agent.id, { phone: "050 123 4567" })), run("agent2", "addClient", client(u.agent2.id, { phone: "00971 50 123 4567" }))]);
  assert.equal(both.filter((x) => x.status === "fulfilled").length, 1);
  assert.equal((await state("owner")).clients[0].phone, "+971501234567");
  await assert.rejects(run("owner", "saveLead", { ...lead("", u.owner.id), clientId: undefined, newClient: { name: "New One", phone: "0501234567", optIn: false } }), /already in the CRM/);
});
test("no advert without a valid permit", async () => {
  const none = await run("owner", "saveListing", listing(u.owner.id, { permitNumber: "", permitExpiry: "" }));
  await assert.rejects(run("owner", "publishListing", { id: none, portals: ["BAYUT"] }), /permit number/);
  const id = await run("owner", "saveListing", listing(u.owner.id));
  await run("owner", "publishListing", { id, portals: ["BAYUT"] });
  await run("owner", "saveListing", { ...listing(u.owner.id, { permitExpiry: "2020-01-01" }), id });
  assert.equal((await state("owner")).listings.find((l) => l.id === id)!.status, "DRAFT");
  await assert.rejects(run("owner", "publishListing", { id, portals: ["BAYUT"] }), /expired/);
  assert.deepEqual((await state("owner")).listings.map((l) => l.ref).sort(), ["VE-1001", "VE-1002"]);
});
test("viewings do not clash", async () => {
  const c = await run("agent", "addClient", client(u.agent.id)), l = await run("agent", "saveLead", lead(c, u.agent.id)), p = await run("agent", "saveListing", listing(u.agent.id));
  const book = (clock: string, date = "2099-03-01") => run("agent", "addViewing", { leadId: l, listingId: p, date, clock });
  await assert.rejects(book("10:00", "2020-03-01"), /future/);
  const both = await Promise.allSettled([book("10:00"), book("10:30")]);
  assert.equal(both.filter((x) => x.status === "fulfilled").length, 1);
  await book("12:00");
  assert.equal((await state("agent")).leads[0].stage, "VIEWING");
});
test("a deal from offer to completed", async () => {
  const c = await run("agent", "addClient", client(u.agent.id)), l = await run("agent", "saveLead", lead(c, u.agent.id)), p = await run("agent", "saveListing", listing(u.agent.id, { offPlan: true, handover: "2099-01-01" }));
  const input = { leadId: l, listingId: p, price: 1_900_000, commissionPercent: 2, agentSharePercent: 50 };
  const both = await Promise.allSettled([run("agent", "addDeal", input), run("agent", "addDeal", input)]);
  assert.equal(both.filter((x) => x.status === "fulfilled").length, 1);
  const deal = (await state("agent")).deals[0];
  await assert.rejects(run("agent", "moveDeal", { id: deal.id, stage: "COMPLETED" }), /missing/);
  await assert.rejects(run("agent2", "moveDeal", { id: deal.id, stage: "NOC" }), /another agent/);
  await run("agent", "addInstalment", { id: deal.id, label: "Booking", percent: 60, dueOn: "2099-01-01" });
  await assert.rejects(run("agent", "addInstalment", { id: deal.id, label: "Rest", percent: 50, dueOn: "2099-01-01" }), /100%/);
  for (const d of deal.documents) await run("agent", "setDocument", { id: deal.id, name: d.name, done: true });
  await run("agent", "moveDeal", { id: deal.id, stage: "COMPLETED" });
  const now = await state("owner");
  assert.deepEqual([now.leads[0].stage, now.listings[0].status, now.deals[0].stage], ["WON", "CLOSED", "COMPLETED"]);
  await assert.rejects(run("agent", "setCommissionReceived", { id: deal.id, received: true }), /accountant/);
  await run("accountant", "setCommissionReceived", { id: deal.id, received: true });
  await assert.rejects(run("agent", "moveDeal", { id: deal.id, stage: "OFFER" }), /completed/);
});
const chatFor = async (mode: string, extra = {}) => {
  const c = await run("agent", "addClient", client(u.agent.id, extra));
  await run("agent", "connectWhatsApp", { number: "+971500000001" });
  await run("agent", "setMyAi", { aiMode: mode, aiCalls: true });
  u.agent = await s.db.user.findUniqueOrThrow({ where: { id: u.agent.id } });
  return run("agent", "openChat", { clientId: c });
};
test("chats: own number only, and no first message without permission", async () => {
  const chatId = await chatFor("OFF", { optIn: false });
  await assert.rejects(run("agent", "sendMessage", { chatId, body: "hi" }), /not agreed/);
  await run("agent", "testClientMessage", { chatId, body: "hello" });
  await run("agent", "sendMessage", { chatId, body: "hi" });
  await assert.rejects(run("owner", "sendMessage", { chatId, body: "hi" }), /only its owner/);
  assert.equal((await s.loadMessages(u.agent, chatId)).messages.length, 2);
  for (const who of ["owner", "manager", "agent2", "other-owner"]) {
    await assert.rejects(s.loadMessages(u[who], chatId), /not found/);
    const seen = await state(who);
    assert.deepEqual([seen.chats.length, seen.calls.length], [0, 0]);
  }
  await assert.rejects(run("agent2", "connectWhatsApp", { number: "+971500000001" }), /already connected/);
  says("unused");
  await run("agent", "testMissedCall", { chatId }); await settled();
  assert.equal((await state("agent")).calls[0].outcome, "MISSED");
});
test("AI answers alone, asks the agent for help and goes on, and waits after a person", async () => {
  const chatId = await chatFor("AUTO");
  const last = async () => (await s.loadMessages(u.agent, chatId)).messages.at(-1)!;
  says("Hello [client], yes.");
  await run("agent", "testClientMessage", { chatId, body: "I am Layla, call me on +971 50 123 4567 or l@x.com" }); await settled();
  assert.deepEqual([(await last()).author, (await last()).body], ["AI", "Hello Layla, yes."]);
  assert.ok(!/Layla|123 4567|l@x\.com/.test(sent), "personal details must not reach the AI");
  sent = "";
  await run("agent", "testClientMessage", { chatId, body: "What is your BEST price?" }); await settled();
  assert.match(sent, /do not discuss it/);
  assert.match((await state("agent")).chats[0].handover!, /best price/);
  assert.equal((await state("agent")).tasks.filter((t) => /best price/.test(t.title) && !/Layla/.test(t.title)).length, 1);
  await run("agent", "testClientMessage", { chatId, body: "Hello?" }); await settled();
  assert.deepEqual([(await last()).author, (await state("agent")).chats[0].handover], ["AI", null], "it goes on by itself");
  await run("agent", "sendMessage", { chatId, body: "I am here" });
  await run("agent", "testClientMessage", { chatId, body: "Thanks" }); await settled();
  assert.equal((await last()).author, "CLIENT", "a person is writing here");
  await s.db.message.updateMany({ where: { author: "PERSON" }, data: { at: new Date(Date.now() - 11 * 60_000) } });
  await run("agent", "testClientMessage", { chatId, body: "Are you there?" }); await settled();
  assert.equal((await last()).author, "AI");
});
test("a person who replies while the AI thinks wins", async () => {
  const chatId = await chatFor("AUTO");
  let go = () => {};
  const wait = new Promise<void>((done) => { go = done; });
  globalThis.fetch = (async () => { await wait; return Response.json({ choices: [{ message: { content: "late" } }] }); }) as typeof fetch;
  await run("agent", "testClientMessage", { chatId, body: "Hi" });
  await run("agent", "sendMessage", { chatId, body: "mine" });
  go(); await settled();
  assert.equal((await s.loadMessages(u.agent, chatId)).messages.at(-1)!.body, "mine");
});
test("suggest mode writes a draft; broken answers call a person", async () => {
  const chatId = await chatFor("SUGGEST");
  says("Draft");
  await run("agent", "testClientMessage", { chatId, body: "Hi" }); await settled();
  assert.equal((await state("agent")).chats[0].draft, "Draft");
  assert.equal((await s.loadMessages(u.agent, chatId)).messages.length, 1);
  assert.ok(!/save_needs|request_viewing/.test(sent), "a draft changes nothing in the CRM");
  says('{"oops": true}');
  await run("agent", "testClientMessage", { chatId, body: "Hi again" }); await settled();
  assert.match((await state("agent")).chats[0].handover!, /could not/);
});
const write = async (chatId: string, body: string) => { await run("agent", "testClientMessage", { chatId, body }); await settled(); };
const publish = async (extra = {}) => { const id = await run("agent", "saveListing", listing(u.agent.id, extra)); await run("agent", "publishListing", { id, portals: ["BAYUT"] }); return id; };
const lastRun = async (who = "agent") => { const { runs } = await s.log.loadAiLog(u[who]); return s.log.loadAiRun(u[who], runs[0].id); };
test("the agent looks up listings, and every step is in the log", async () => {
  const chatId = await chatFor("AUTO");
  await publish(); await run("agent", "saveListing", listing(u.agent.id, { title: "Secret draft" }));
  says({ tool: "search_listings", with: { area: "marina", beds: "2", max_price: null, purpose: "" } }, "Yes [client], one for AED 2,000,000.");
  await write(chatId, "2 bed in Marina?");
  assert.match(lastBody, /VE-1001/);
  assert.ok(!sent.includes("Secret draft") && !sent.includes("private"));
  assert.equal((await state("agent")).chats[0].last!.body, "Yes Layla, one for AED 2,000,000.");
  const log = await lastRun();
  assert.deepEqual([log.status, log.toolCalls, log.modelCalls, log.tokensIn], ["ANSWERED", 1, 2, 20]);
  assert.deepEqual(log.steps.map((x) => x.type), ["MODEL", "TOOL", "MODEL"]);
  for (const who of ["owner", "manager", "agent2", "other-owner"]) { assert.equal((await s.log.loadAiLog(u[who])).runs.length, 0); await assert.rejects(s.log.loadAiRun(u[who], log.id), /not found/); }
});
test("a small company gives the AI all its listings at once", async () => {
  const { catalog } = await import("../src/server/agent");
  const chatId = await chatFor("AUTO");
  await publish(); await run("agent", "saveListing", listing(u.agent.id, { title: "Secret draft" }));
  catalog.max = 12;
  says("Yes, AED 2,000,000.");
  await write(chatId, "2 bed in Marina?");
  catalog.max = 0;
  assert.ok(sent.includes("VE-1001") && !sent.includes("Secret draft") && !sent.includes("search_listings"));
  assert.equal(asked, 1);
  assert.equal((await state("agent")).chats[0].last!.body, "Yes, AED 2,000,000.");
});
test("the agent never sends a price it made up", async () => {
  const chatId = await chatFor("AUTO");
  await publish();
  says({ tool: "search_listings", with: {} }, "It costs AED 1.5 million.", "It costs AED 2 million.");
  await write(chatId, "Price?");
  assert.equal((await state("agent")).chats[0].last!.body, "It costs AED 2 million.");
  says("It costs AED 1,500,000.");
  await write(chatId, "Sure?");
  assert.match((await state("agent")).chats[0].handover!, /not sure about a price/);
  assert.ok(!(await s.loadMessages(u.agent, chatId)).messages.some((m) => m.body.includes("1,500,000")));
});
test("the agent saves a lead and asks for a viewing once", async () => {
  const chatId = await chatFor("AUTO");
  await publish();
  const soon = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
  const need = { tool: "save_needs", with: { purpose: "SALE", area: "Dubai Marina", property_type: "Apartment", beds: 2, budget: 2_100_000 } }, view = { tool: "request_viewing", with: { ref: "ve-1001", date: soon, time: "15:00" } };
  says({ ...need, with: { ...need.with, budget: 2_000_000 } }, need, view, view, { tool: "request_viewing", with: { ref: "VE-1001", date: "2020-01-01", time: "15:00" } }, "The agent will confirm.");
  await write(chatId, "Up to 2.1 million. Tomorrow at 3 please");
  const now = await state("agent");
  assert.deepEqual([now.leads.length, now.leads[0].source, now.leads[0].agentId, now.tasks.length, now.viewings.length], [1, "WHATSAPP", u.agent.id, 1, 0]);
  assert.match(lastBody, /next 90 days/);
  assert.match(lastBody, /never named this budget/);
  assert.ok(!/Layla/.test(JSON.stringify(now.tasks)), "the whole team sees tasks");
  assert.equal(now.chats[0].handover, null);
  says({ ...need, with: { ...need.with, budget: 3_000_000, message_to_client: "Noted, [client]." } });
  await write(chatId, "I can pay 3 million");
  assert.equal(asked, 1);
  assert.equal((await state("agent")).chats[0].last!.author === "AI" || (await s.loadMessages(u.agent, chatId)).messages.some((m) => m.body === "Noted, Layla."), true);
  const after = (await state("agent")).leads;
  assert.deepEqual([after.length, after[0].budget], [1, 2_100_000]);
  assert.match(after[0].notes, /3,000,000/);
});
test("odd tool calls do no harm, and a tool can call a person", async () => {
  const chatId = await chatFor("AUTO");
  says({ tool: "drop_table", with: {} }, { tool: "request_viewing", with: { ref: 5 } }, { tool: "hand_over", with: { reason: "wants to negotiate", message_to_client: "One moment, [client]." } });
  await write(chatId, "Can you do cheaper?");
  assert.match((await state("agent")).chats[0].handover!, /negotiate/);
  assert.ok((await s.loadMessages(u.agent, chatId)).messages.some((m) => m.author === "AI" && m.body === "One moment, Layla."));
  says({ tool: "get_client_record", with: {} });
  await write(chatId, "Hello?");
  assert.match((await state("agent")).chats[0].handover!, /could not find/);
  assert.equal(asked, 6);
});
test("a slow model does not hold up the client", async () => {
  const chatId = await chatFor("AUTO");
  s.ai.patience.ms = 30;
  let first = true;
  globalThis.fetch = ((_: string, init: { signal: AbortSignal }) => {
    if (!first) return Promise.resolve(Response.json({ choices: [{ message: { content: "Quick" } }] }));
    first = false;
    return new Promise((_, no) => init.signal.addEventListener("abort", () => no(init.signal.reason)));
  }) as unknown as typeof fetch;
  await write(chatId, "Hi");
  s.ai.patience.ms = 20_000;
  assert.equal((await state("agent")).chats[0].last!.body, "Quick");
  assert.equal((await lastRun()).status, "ANSWERED");
});
test("when no model answers, a person is called and the log says why", async () => {
  const chatId = await chatFor("AUTO");
  says(429);
  await write(chatId, "Hi");
  assert.match((await state("agent")).chats[0].handover!, /busy/);
  const log = await lastRun();
  assert.equal(log.status, "FAILED");
  assert.ok(log.steps.length > 3 && log.steps.every((x) => !x.ok));
});
const voice = async (chatId: string) => { const id = await s.db.$transaction((tx) => s.answer.receive(tx, chatId, "Voice message", { mime: "audio/webm", data: new Uint8Array(900) })); await s.answer.answerClient(chatId, id); return id; };
test("a missed call and voice messages", async () => {
  const chatId = await chatFor("AUTO");
  says("Yes, we do."); voiceWorks = true; heard = "Do you have a villa? I am Layla";
  await run("agent", "testMissedCall", { chatId }); await settled();
  let list = (await s.loadMessages(u.agent, chatId)).messages;
  assert.deepEqual(list.map((m) => [m.author, m.voice]), [["SYSTEM", false], ["AI", true]]);
  await voice(chatId);
  list = (await s.loadMessages(u.agent, chatId)).messages;
  assert.deepEqual(list.slice(-2).map((m) => [m.author, m.voice, m.body]), [["CLIENT", true, heard], ["AI", true, "Yes, we do."]]);
  assert.ok(!sent.includes("Layla"));
  const call = (await state("agent")).calls[0];
  assert.deepEqual([call.handledBy, call.transcript.length], ["AI", 2]);
  assert.deepEqual((await lastRun()).steps.map((x) => x.type), ["HEARING", "MODEL", "SPEECH"]);
  const { loadVoice } = await import("../src/server/state");
  assert.equal((await loadVoice(u.agent, list.at(-1)!.id)).data.length, 900);
  for (const who of ["owner", "manager", "agent2", "other-owner"]) await assert.rejects(loadVoice(u[who], list.at(-1)!.id), /not found/);
  await s.db.client.updateMany({ data: { language: "Urdu" } }); spokenIn = "hin"; heard = "हिंदी";
  await voice(chatId);
  assert.equal((await s.loadMessages(u.agent, chatId)).messages.at(-2)!.body, "اردو");
  spokenIn = "eng"; heard = "Hello";
  voiceWorks = false;
  await voice(chatId);
  assert.equal((await s.loadMessages(u.agent, chatId)).messages.at(-2)!.body, "Hello");
  const last = (await s.loadMessages(u.agent, chatId)).messages.at(-1)!;
  assert.deepEqual([last.author, last.voice], ["AI", false]);
  heard = "";
  await voice(chatId);
  assert.match((await state("agent")).chats[0].handover!, /could not be understood/);
});
test("prices are understood in every way of writing", () => {
  const { inventedNumber, redact } = s.ai;
  assert.equal(inventedNumber("AED 2.45M, or 2,450,000, about 2.4 million", "Price AED 2,450,000 and 2,400,000"), undefined);
  assert.equal(inventedNumber("rent 95k a year for 1200 sq ft, 2 bed", "AED 95,000 a year"), undefined);
  assert.equal(inventedNumber("only 900,000", "AED 95,000 a year"), 900000);
  assert.equal(redact("on 2027-01-14, call 050 123 4567", []), "on 2027-01-14, call [number]");
});
test("someone leaves", async () => {
  const chatId = await chatFor("AUTO");
  await s.db.session.create({ data: { tokenHash: "x", userId: u.agent.id, expiresAt: new Date(Date.now() + 1e6) } });
  await run("manager", "deactivateUser", { id: u.agent.id, handTo: u.agent2.id });
  assert.equal((await state("agent2")).clients.length, 1);
  assert.equal(await s.db.session.count(), 0);
  assert.equal((await s.loadMessages(u.owner, chatId)).chat.userId, u.agent.id);
  await assert.rejects(s.loadMessages(u.manager, chatId), /not found/);
  await assert.rejects(run("agent", "addClient", client(u.agent.id)), /not active/);
  await assert.rejects(run("owner", "addClient", client(u.agent.id)), /no longer active/);
});
test("odd input is refused for every action", async () => {
  const { actions } = await import("../src/server/actions");
  for (const name of Object.keys(actions)) for (const bad of [null, [], "x", { id: { not: "" } }, { id: "'; DROP TABLE x" }, { chatId: 5 }])
    await run("owner", name, bad as object).then(() => assert.ok(["disconnectWhatsApp", "setMyAi", "hideSender"].includes(name), name), (e: Error) => assert.ok(["ZodError", "Error"].includes(e.name) && !/prisma/i.test(e.message), `${name}: ${e.name} ${e.message}`));
  await assert.rejects(run("owner", "constructor", {}), /Not found/);
});
test("Groq is asked first with its own key, and an outage does not silence the AI for good", async () => {
  const chatId = await chatFor("AUTO"), asked: string[] = [];
  let up = true;
  process.env.GROQ_API_KEY = "groq-key";
  globalThis.fetch = (async (url: string, init: { body: string; headers: Record<string, string> }) => {
    asked.push(`${new URL(url).host} ${JSON.parse(init.body).model} ${init.headers.authorization}`);
    return up ? Response.json({ choices: [{ message: { content: "Hello from Groq" } }] }) : Response.json({ error: { message: "bad key" } }, { status: 401 });
  }) as unknown as typeof fetch;
  await write(chatId, "Hi");
  assert.deepEqual(asked, ["api.groq.com openai/gpt-oss-120b Bearer groq-key"]);
  delete process.env.GROQ_API_KEY; up = false;
  await write(chatId, "Are you there?");
  assert.match((await state("agent")).chats[0].handover!, /account does not work/);
  up = true;
  await write(chatId, "Hello?");
  const { chat, messages } = await s.loadMessages(u.agent, chatId);
  assert.deepEqual([chat.handover, messages.at(-1)!.author], [null, "AI"]);
  assert.match(asked.at(-1)!, /^openrouter\.ai/);
});process.env.ELEVENLABS_TEXT = "off";

test("tools and history for the ElevenLabs agent fit into one prompt, and its JSON becomes tool calls", async () => {
  const { promptOf, answerOf } = await import("../src/server/text-agent"), tool = { function: { name: "look", description: "Looks.", parameters: { a: { b: {} } } } };
  const { prompt, question } = promptOf([{ role: "system", content: "RULES" }, { role: "user", content: "Hi" }, { role: "assistant", content: null, tool_calls: [{ id: "1", type: "function", function: { name: "look", arguments: "{}" } }] }, { role: "tool", tool_call_id: "1", content: "FOUND" }], [tool]);
  for (const part of ["RULES", "look: Looks.", "CLIENT: Hi", "used look", "TOOL RESULT: FOUND"]) assert.ok(prompt.includes(part), part);
  assert.ok(!/{{|}}/.test(prompt)); assert.match(question, /From the CRM/);
  assert.equal(promptOf([{ role: "system", content: "R" }, { role: "user", content: "Hi" }], []).question, "Hi");
  const { calls } = answerOf('```json\n{"tools":[{"name":"look","arguments":{"a":1}}]}\n```');
  assert.deepEqual([calls[0].function.name, calls[0].function.arguments], ["look", '{"a":1}']);
  assert.equal(answerOf("Hello").text, "Hello"); assert.equal(answerOf('{"tools": broken').calls.length, 0);
});
