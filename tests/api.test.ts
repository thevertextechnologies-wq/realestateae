/** Runs against an empty throwaway database: TEST_DATABASE_URL=postgresql://... npm test */
import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { execSync } from "node:child_process";
import type { User } from "../src/generated/prisma/client";
import type { Assistant, Database } from "../src/lib/types";

const url = process.env.TEST_DATABASE_URL ?? "";
if (!/@(localhost|127\.0\.0\.1)[:/]/.test(url)) throw new Error("TEST_DATABASE_URL must be a local database: the tests delete everything in it");
process.env.DATABASE_URL = process.env.DIRECT_URL = url;
process.env.OPENROUTER_API_KEY = "test";

let s: { db: typeof import("../src/server/db").db; runAction: typeof import("../src/server/actions").runAction; loadState: typeof import("../src/server/state").loadState; loadMessages: typeof import("../src/server/state").loadMessages; ai: typeof import("../src/server/ai") };
const u: Record<string, User> = {};
const jobs: Promise<unknown>[] = [];
const run = (who: string, name: string, input: object) => s.runAction(u[who], name, input, (work) => jobs.push(work())) as Promise<string>;
const state = (who: string): Promise<Database> => s.loadState(u[who]);
const settled = async () => { await Promise.all(jobs.splice(0)); };
const says = (content: object | string) => { globalThis.fetch = (async (_: unknown, init: { body: string }) => { sent = init.body; return Response.json({ choices: [{ message: { content: typeof content === "string" ? content : JSON.stringify(content) } }] }); }) as unknown as typeof fetch; };
let sent = "", n = 0;
const phone = () => `+97150${String(1_000_000 + ++n)}`;
const client = (agentId: string, extra = {}) => ({ name: "Layla Nasser", phone: phone(), email: "", kind: "BUYER", nationality: "", language: "English", agentId, notes: "private", optIn: true, ...extra });
const lead = (clientId: string, agentId: string, extra = {}) => ({ clientId, agentId, source: "BAYUT", purpose: "SALE", area: "Dubai Marina", propertyType: "Apartment", beds: 2, budget: 2_000_000, listingId: null, followUpOn: null, notes: "", ...extra });
const listing = (agentId: string, extra = {}) => ({ title: "Marina view home", purpose: "SALE", propertyType: "Apartment", area: "Dubai Marina", building: "Tower A", beds: 2, baths: 2, sizeSqft: 1200, price: 2_000_000, offPlan: false, handover: "", permitNumber: "71000", permitExpiry: "2099-01-01", agentId, ownerId: null, description: "", ...extra });
const assistant: Assistant = { name: "Vera", greeting: "Hello {name}", languages: ["English"], hoursFrom: "09:00", hoursTo: "18:00", when: "ALWAYS", handoverWords: "best price", mayBookViewings: true, maySendListings: true, voice: "", recordCalls: true, knowledge: [] };

before(async () => {
  execSync("npx prisma migrate deploy", { stdio: "pipe", env: process.env });
  s = { ...(await import("../src/server/db")), ...(await import("../src/server/actions")), ...(await import("../src/server/state")), ai: await import("../src/server/ai") };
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
  await assert.rejects(run("other-owner", "resetPassword", { id: u.agent.id, password: "abcdefgh12345" }), /no longer exists/);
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
  for (const [who, name, input] of [["accountant", "addClient", client(u.accountant.id)], ["coordinator", "saveLead", lead(c, u.agent.id)], ["agent", "saveCompany", { name: "x", orn: "", trn: "", phone: "", address: "", permitWarningDays: 5, defaultCommission: 2, defaultAgentShare: 5 }], ["manager", "saveCompany", { name: "x", orn: "", trn: "", phone: "", address: "", permitWarningDays: 5, defaultCommission: 2, defaultAgentShare: 5 }], ["agent", "saveAssistant", assistant], ["agent", "resetPassword", { id: u.owner.id, password: "abcdefgh12345" }], ["manager", "resetPassword", { id: u.owner.id, password: "abcdefgh12345" }], ["manager", "deactivateUser", { id: u.owner.id, handTo: u.agent.id }]] as [string, string, object][])
    await assert.rejects(run(who, name, input), /does not allow|Only the owner/, `${who} ${name}`);
  const person = { name: "New Person", email: "n@a.test", phone: phone(), role: "MANAGER", jobTitle: "", brn: "", brnExpiry: "", password: "abcdefgh12345" };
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
  return run("agent", "openChat", { clientId: c });
};
test("chats: own number only, and no first message without permission", async () => {
  const chatId = await chatFor("OFF", { optIn: false });
  await assert.rejects(run("agent", "sendMessage", { chatId, body: "hi" }), /not agreed/);
  await run("agent", "testClientMessage", { chatId, body: "hello" });
  await run("agent", "sendMessage", { chatId, body: "hi" });
  await assert.rejects(run("owner", "sendMessage", { chatId, body: "hi" }), /only its owner/);
  assert.equal((await s.loadMessages(u.owner, chatId)).messages.length, 2);
  await assert.rejects(s.loadMessages(u.agent2, chatId), /not found/);
  await assert.rejects(s.loadMessages(u["other-owner"], chatId), /not found/);
  await assert.rejects(run("agent2", "connectWhatsApp", { number: "+971500000001" }), /already connected/);
  await run("agent", "testMissedCall", { chatId });
  assert.equal((await state("owner")).calls[0].outcome, "MISSED");
});
test("AI answers alone, steps back, and keeps quiet after a person", async () => {
  const chatId = await chatFor("AUTO");
  const last = async () => (await s.loadMessages(u.agent, chatId)).messages.at(-1)!;
  says({ reply: "Hello [client], yes.", handover: null });
  await run("agent", "testClientMessage", { chatId, body: "I am Layla, call me on +971 50 123 4567 or l@x.com" }); await settled();
  assert.deepEqual([(await last()).author, (await last()).body], ["AI", "Hello Layla, yes."]);
  assert.ok(!/Layla|123 4567|l@x\.com/.test(sent), "personal details must not reach the AI");
  sent = "";
  await run("agent", "testClientMessage", { chatId, body: "What is your BEST price?" }); await settled();
  assert.equal(sent, "");
  assert.match((await state("agent")).chats[0].handover!, /best price/);
  await run("agent", "testClientMessage", { chatId, body: "Hello?" }); await settled();
  assert.equal((await last()).author, "CLIENT");
  await run("agent", "giveBackToAi", { chatId });
  await run("agent", "sendMessage", { chatId, body: "I am here" });
  assert.ok((await state("agent")).chats[0].handover);
});
test("a person who replies while the AI thinks wins", async () => {
  const chatId = await chatFor("AUTO");
  let go = () => {};
  const wait = new Promise<void>((done) => { go = done; });
  globalThis.fetch = (async () => { await wait; return Response.json({ choices: [{ message: { content: '{"reply":"late","handover":null}' } }] }); }) as typeof fetch;
  await run("agent", "testClientMessage", { chatId, body: "Hi" });
  await run("agent", "sendMessage", { chatId, body: "mine" });
  go(); await settled();
  assert.equal((await s.loadMessages(u.agent, chatId)).messages.at(-1)!.body, "mine");
});
test("suggest mode writes a draft; broken answers call a person", async () => {
  const chatId = await chatFor("SUGGEST");
  says("```json\n{\"reply\":\"Draft\",\"handover\":null}\n```");
  await run("agent", "testClientMessage", { chatId, body: "Hi" }); await settled();
  assert.equal((await state("agent")).chats[0].draft, "Draft");
  assert.equal((await s.loadMessages(u.agent, chatId)).messages.length, 1);
  says("I cannot do JSON");
  await run("agent", "testClientMessage", { chatId, body: "Hi again" }); await settled();
  assert.match((await state("agent")).chats[0].handover!, /could not/);
});
test("someone leaves", async () => {
  const chatId = await chatFor("AUTO");
  await s.db.session.create({ data: { tokenHash: "x", userId: u.agent.id, expiresAt: new Date(Date.now() + 1e6) } });
  await run("manager", "deactivateUser", { id: u.agent.id, handTo: u.agent2.id });
  assert.equal((await state("agent2")).clients.length, 1);
  assert.equal(await s.db.session.count(), 0);
  assert.equal((await s.loadMessages(u.owner, chatId)).chat.userId, u.agent.id);
  await assert.rejects(run("agent", "addClient", client(u.agent.id)), /not active/);
  await assert.rejects(run("owner", "addClient", client(u.agent.id)), /no longer active/);
});
test("odd input is refused for every action", async () => {
  const { actions } = await import("../src/server/actions");
  for (const name of Object.keys(actions)) for (const bad of [null, [], "x", { id: { not: "" } }, { id: "'; DROP TABLE x" }, { chatId: 5 }])
    await run("owner", name, bad as object).then(() => assert.ok(["disconnectWhatsApp", "setMyAi"].includes(name), name), (e: Error) => assert.ok(["ZodError", "Error"].includes(e.name) && !/prisma/i.test(e.message), `${name}: ${e.name} ${e.message}`));
  await assert.rejects(run("owner", "constructor", {}), /Not found/);
});
