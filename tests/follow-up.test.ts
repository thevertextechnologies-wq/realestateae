/** Follow-up pipelines and passwords. Same database rules as api.test.ts. */
import { execSync } from "node:child_process";
import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import type { User } from "../src/generated/prisma/client";
import { passwordRules, isPersonal } from "../src/lib/password";
import { insideHours, templates } from "../src/lib/pipeline";

const url = process.env.TEST_DATABASE_URL ?? "";
if (!/@(localhost|127\.0\.0\.1)[:/]/.test(url)) throw new Error("TEST_DATABASE_URL must be a local database: the tests delete everything in it");
process.env.ELEVENLABS_TEXT = "off";
process.env.DATABASE_URL = process.env.DIRECT_URL = url;
process.env.OPENROUTER_API_KEY = "test"; process.env.ELEVENLABS_API_KEY = "";

let db: typeof import("../src/server/db").db, actions: typeof import("../src/server/actions"), fu: typeof import("../src/server/follow-up"), state: typeof import("../src/server/state"), inbox: typeof import("../src/server/whatsapp/inbox"), link: typeof import("../src/server/whatsapp/link"), outbox: typeof import("../src/server/whatsapp/outbox");
const u: Record<string, User> = {}, jobs: Promise<unknown>[] = [];
const fresh = (who: string) => db.user.findUniqueOrThrow({ where: { id: u[who].id } });
const run = async (who: string, name: string, input: object) => actions.runAction(await fresh(who), name, input, (w) => jobs.push(w())) as Promise<string>;
const see = async (who: string) => state.loadState(await fresh(who));
let asked = 0, prompt = "", during: (() => Promise<unknown>) | null = null;
const says = (reply: string | { with: object }) => { asked = 0; globalThis.fetch = (async (_: string, init: { body: string }) => {
  asked++; prompt = init.body; await during?.();
  return Response.json({ choices: [{ message: typeof reply === "string" ? { content: reply } : { content: null, tool_calls: [{ id: "c", type: "function", function: { name: "do_not_send", arguments: JSON.stringify(reply.with) } }] } }] });
}) as unknown as typeof fetch; };
let n = 0;
const lead = async (who: string, optIn = true) => {
  const phone = `+97155${1_000_000 + ++n}`, clientId = await run(who, "addClient", { name: "Layla Nasser", phone, email: "", kind: "BUYER", nationality: "", language: "English", agentId: u[who].id, notes: "", optIn });
  return { phone, clientId, id: await run(who, "saveLead", { clientId, agentId: u[who].id, source: "BAYUT", purpose: "SALE", area: "Dubai Marina", propertyType: "Apartment", beds: 2, budget: 2_000_000, listingId: null, followUpOn: null, notes: "" }) };
};
const step = (more = {}) => ({ id: "s" + Math.random(), kind: "MESSAGE", wait: 0, unit: "MINUTES", exact: false, text: "Say hello", ...more });
const pipeline = async (who: string, more = {}, on = true) => { const id = await run(who, "savePipeline", { shared: false, name: "P", trigger: "NEW_LEAD", prompt: "GOAL-TEXT", hoursFrom: "00:00", hoursTo: "23:59", steps: [step(), step({ wait: 2, unit: "DAYS" })], ...more }); if (on) await run(who, "setPipelineActive", { id, active: true }); return id; };
const all = () => db.followUp.findMany({ orderBy: { createdAt: "asc" } });
const due = async () => { await db.followUp.updateMany({ data: { nextAt: new Date(Date.now() - 1000), sentAt: null } }); const f = await fu.dueFollowUp(u.agent.id); if (f) await fu.runFollowUp(f.id); return (await all())[0]; };
const messages = () => db.message.findMany({ orderBy: { at: "asc" } });

before(async () => { execSync("npx prisma migrate deploy", { stdio: "pipe", env: process.env });
  db = (await import("../src/server/db")).db; actions = await import("../src/server/actions"); fu = await import("../src/server/follow-up"); state = await import("../src/server/state"); inbox = await import("../src/server/whatsapp/inbox"); link = await import("../src/server/whatsapp/link"); outbox = await import("../src/server/whatsapp/outbox");
});
beforeEach(async () => {
  during = null; says("Hello [client], still looking?");
  await db.$executeRawUnsafe(`TRUNCATE "Company", "RateLimit" CASCADE`);
  const assistant = { name: "Vera", greeting: "Hi {name}, assistant of {agent}.", languages: ["English"], hoursFrom: "09:00", hoursTo: "18:00", when: "ALWAYS", handoverWords: "", mayBookViewings: true, maySendListings: true, voice: "", knowledge: [], instructions: "COMPANY-TEXT" };
  const company = await db.company.create({ data: { name: "a", assistant } }), other = await db.company.create({ data: { name: "b", assistant } });
  for (const [key, role] of [["owner", "OWNER"], ["agent", "AGENT"], ["agent2", "AGENT"], ["accountant", "ACCOUNTANT"], ["stranger", "OWNER"]] as const) u[key] = await db.user.create({ data: { companyId: key === "stranger" ? other.id : company.id, name: `${key} Person`, email: `${key}@fu.test`, passwordHash: "x", mustChangePassword: false, role } });
  await run("agent", "connectWhatsApp", { number: "+971500000001" }); await run("agent", "setMyAi", { aiMode: "AUTO", aiInstructions: "MY-TEXT" });
});
after(() => db.$disconnect());

test("a new lead goes through the steps, with everyone's instructions", async () => {
  await pipeline("agent", { steps: [step(), step({ wait: 2, unit: "DAYS", exact: true, text: "Dear {name}, {agent} here" }), step({ kind: "TASK", text: "Call them" })] });
  const { id } = await lead("agent");
  assert.equal(await fu.enrol(u.agent.id), 1); assert.equal(await fu.enrol(u.agent.id), 0);
  let f = await due();
  assert.deepEqual([f.step, f.status], [1, "ACTIVE"]);
  assert.ok(f.nextAt.getTime() > Date.now() + 1.9 * 86_400_000);
  for (const part of ["COMPANY-TEXT", "MY-TEXT", "GOAL-TEXT", "Say hello", "Never guess prices"]) assert.ok(prompt.includes(part), part);
  assert.ok(!/Layla|Nasser|97155/.test(prompt));
  assert.equal((await db.lead.findUniqueOrThrow({ where: { id } })).stage, "CONTACTED");
  await due(); f = await due();
  assert.deepEqual((await messages()).map((m) => [m.author, m.body]), [["AI", "Hello Layla, still looking?"], ["AI", "Dear Layla, agent here"]]);
  assert.equal(asked, 1);
  const [task] = await db.task.findMany();
  assert.match(task.title, /^Call them \(client \.\.\.\d{4}\)$/);
  assert.deepEqual([f.status, f.step, (f.log as object[]).length], ["DONE", 3, 3]);
  assert.equal((await run("agent", "setMyAi", { aiMode: "AUTO" }), await see("agent")).myInstructions, "MY-TEXT");
});
test("who may not be written to is left alone", async () => {
  await lead("agent"); // older than the pipeline
  const p = await pipeline("agent");
  await lead("agent", false);
  assert.equal(await fu.enrol(u.agent.id), 0);
  const { id, clientId } = await lead("agent", false);
  await assert.rejects(run("agent", "startFollowUp", { leadId: id, pipelineId: p }), /not agreed/);
  await db.client.update({ where: { id: clientId }, data: { optIn: true, noFollowUps: true } });
  assert.equal(await fu.enrol(u.agent.id), 0);
  await assert.rejects(run("agent", "startFollowUp", { leadId: id, pipelineId: p }), /does not want/);
  await db.client.update({ where: { id: clientId }, data: { noFollowUps: false } });
  await run("agent", "startFollowUp", { leadId: id, pipelineId: p });
  await db.client.update({ where: { id: clientId }, data: { optIn: false } });
  assert.match((await due()).reason, /not agreed/);
  assert.equal((await messages()).length, 0);
});
test("the answer of the client ends it, also while the AI writes, and STOP is remembered", async () => {
  const p = await pipeline("agent"), { id, clientId, phone } = await lead("agent");
  await fu.enrol(u.agent.id); await due();
  await run("agent", "linkWhatsApp", { confirm: true }); await link.linked(u.agent.id, "971500000001");
  const arrive = (body: string) => inbox.saveArrived(u.agent.id, { phone, name: "", waId: "W" + Math.random(), fromMe: false, body, at: new Date() });
  during = () => arrive("Yes!");
  assert.equal((await due()).status, "REPLIED");
  during = null;
  assert.equal((await messages()).filter((m) => m.author === "AI").length, 1);
  await run("agent", "startFollowUp", { leadId: id, pipelineId: p });
  const f = await due(); assert.equal(f.status, "ACTIVE");
  assert.equal((await outbox.nextMessages([u.agent.id])).length, 1);
  await arrive("Please STOP!");
  assert.equal((await all())[0].status, "REPLIED");
  assert.equal((await db.client.findUniqueOrThrow({ where: { id: clientId } })).noFollowUps, true);
  await assert.rejects(run("agent", "startFollowUp", { leadId: id, pipelineId: p }), /does not want/);
});
test("a quiet client is reminded, a waiting one is not", async () => {
  await pipeline("agent", { trigger: "NO_REPLY" });
  await db.pipeline.updateMany({ data: { activeSince: new Date(Date.now() - 5 * 86_400_000) } });
  const a = await lead("agent"), b = await lead("agent"), old = new Date(Date.now() - 2 * 86_400_000);
  for (const [x, last] of [[a, "PERSON"], [b, "CLIENT"]] as const) await db.chat.create({ data: { companyId: u.agent.companyId, userId: u.agent.id, number: "+971500000001", clientId: x.clientId, clientWrote: true, lastMessageAt: old, messages: { create: [{ author: last, body: "x", at: old }] } } });
  assert.equal(await fu.enrol(u.agent.id), 1);
  assert.equal((await all())[0].leadId, a.id);
});
test("suggest mode writes a draft; off waits; the agent's own message gives time", async () => {
  await run("agent", "setMyAi", { aiMode: "SUGGEST" });
  await pipeline("agent"); await lead("agent"); await fu.enrol(u.agent.id);
  assert.equal((await due()).step, 1);
  const chat = await db.chat.findFirstOrThrow();
  assert.equal(chat.draft, "Hello Layla, still looking?"); assert.equal((await messages()).length, 0);
  assert.match((await due()).reason, /draft/);
  await run("agent", "sendMessage", { chatId: chat.id, body: chat.draft! });
  assert.ok((await all())[0].nextAt.getTime() > Date.now() + 86_400_000);
  await run("agent", "setMyAi", { aiMode: "OFF" });
  assert.match((await due()).reason, /AI is off/);
});
test("invented prices, a careful AI, a broken AI, limits and hours", async () => {
  await pipeline("agent"); await lead("agent"); await fu.enrol(u.agent.id);
  says("A flat for AED 777,000!");
  let f = await due(); assert.deepEqual([asked, f.step, f.tries], [2, 0, 1]);
  await db.followUp.updateMany({ data: { tries: 5 } });
  assert.match((await due()).reason, /did not work five times/);
  await db.followUp.deleteMany(); await fu.enrol(u.agent.id);
  says({ with: { reason: "all settled" } });
  f = await due(); assert.deepEqual([f.status, f.reason], ["STOPPED", "The AI did not send it: all settled"]);
  assert.equal((await messages()).length, 0);
  says("Hi"); await db.followUp.deleteMany(); await lead("agent"); await fu.enrol(u.agent.id); await fu.enrol(u.agent.id);
  const [one, two] = await all();
  await db.followUp.updateMany({ data: { nextAt: new Date(0) } });
  await Promise.all([fu.runFollowUp(one.id), fu.runFollowUp(one.id)]); await fu.runFollowUp(two.id);
  assert.equal((await messages()).length, 1);
  const at = Date.parse("2027-01-05T20:00:00+04:00"), hours = { hoursFrom: "09:00", hoursTo: "18:00" };
  assert.equal(insideHours(at, hours), Date.parse("2027-01-06T09:00:00+04:00"));
  assert.equal(insideHours(at - 6 * 3_600_000, hours), at - 6 * 3_600_000);
});
test("rights: own and team pipelines, and only from the agent's own number", async () => {
  await assert.rejects(run("agent", "savePipeline", { shared: true, name: "T", trigger: "MANUAL", prompt: "", hoursFrom: "09:00", hoursTo: "18:00", steps: [step()] }), /owner or a manager/);
  await assert.rejects(run("accountant", "savePipeline", { shared: false, name: "T", trigger: "MANUAL", prompt: "", hoursFrom: "09:00", hoursTo: "18:00", steps: [step()] }), /role/);
  const team = await pipeline("owner", { shared: true, trigger: "MANUAL" }), own = await pipeline("agent", { trigger: "MANUAL" });
  assert.deepEqual((await see("agent")).pipelines.map((p) => p.id), [team, own]);
  for (const [who, count] of [["agent2", 1], ["owner", 1], ["accountant", 0], ["stranger", 0]] as const) assert.equal((await see(who)).pipelines.length, count, who);
  await assert.rejects(run("agent", "setPipelineActive", { id: team, active: false }), /team pipeline/);
  await assert.rejects(run("owner", "deletePipeline", { id: own }), /no longer exists/);
  await assert.rejects(run("stranger", "deletePipeline", { id: team }), /no longer exists/);
  const { id } = await lead("agent");
  await assert.rejects(run("owner", "startFollowUp", { leadId: id, pipelineId: team }), /Only the agent/);
  await run("agent", "startFollowUp", { leadId: id, pipelineId: team });
  await assert.rejects(run("agent", "startFollowUp", { leadId: id, pipelineId: own }), /in a pipeline already/);
  const f = (await all())[0];
  assert.equal((await see("agent2")).followUps.length, 0);
  await assert.rejects(run("agent2", "stopFollowUp", { id: f.id }), /another agent/);
  await assert.rejects(run("owner", "runFollowUp", { id: f.id }), /no longer exists/);
  await run("agent", "runFollowUp", { id: f.id }); await Promise.all(jobs.splice(0));
  const boss = await see("owner");
  assert.deepEqual([boss.followUps[0].step, boss.followUps[0].log[0].did, boss.chats.length], [1, "Message sent", 0]);
  assert.ok(!JSON.stringify(boss).includes("still looking"));
  await run("owner", "setPipelineActive", { id: team, active: false });
  assert.equal((await all())[0].status, "STOPPED");
  for (const t of templates) await run("owner", "savePipeline", { ...t, shared: true, steps: t.steps.map((s, i) => ({ ...s, id: String(i) })) });
});
test("weak passwords are refused", async () => {
  const good = (p: string) => passwordRules.every((r) => r.ok(p));
  for (const p of ["Short-1a", "alllowercase-1", "NoNumbers-Here", "NoSigns2Here44", "Password-2026!", "P@ssw0rd-2026!", "Qwertyuiop-1!", "Xk-12345-Ytr", "Aaaa-bbbb-1Z", "Falcon-54321-x"]) assert.equal(good(p), false, p);
  for (const p of ["Quiet-Harbor-27", "Blue_Falcon?82", "صقر-أزرق-هادئ-82"]) assert.equal(good(p), true, p);
  assert.equal(isPersonal("Layla-Moon-82", "Layla Nasser", "l@x.ae"), true); assert.equal(isPersonal("Blue-Moon-82", "Layla Nasser", "l@x.ae"), false);
  await assert.rejects(run("owner", "resetPassword", { id: u.agent.id, password: "abcdefgh12" }), /not strong enough/);
  await assert.rejects(run("owner", "resetPassword", { id: u.agent.id, password: "Agent-Moon-82" }), /name or email/);
  await run("owner", "resetPassword", { id: u.agent.id, password: "Quiet-Harbor-27" });
});
