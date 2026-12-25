/** Team chat, boards, tickets and the AI's memory. Same database rules as api.test.ts. */
import { execSync } from "node:child_process";
import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import type { User } from "../src/generated/prisma/client";

const url = process.env.TEST_DATABASE_URL ?? "";
if (!/@(localhost|127\.0\.0\.1)[:/]/.test(url)) throw new Error("TEST_DATABASE_URL must be a local database: the tests delete everything in it");
process.env.ELEVENLABS_TEXT = "off";
process.env.DATABASE_URL = process.env.DIRECT_URL = url; process.env.OPENROUTER_API_KEY = "test"; process.env.ELEVENLABS_API_KEY = "";

let db: typeof import("../src/server/db").db, actions: typeof import("../src/server/actions"), state: typeof import("../src/server/state"), ws: typeof import("../src/server/workspace");
const u: Record<string, User> = {}, jobs: Promise<unknown>[] = [];
const run = async (who: string, name: string, input: object) => actions.runAction(await db.user.findUniqueOrThrow({ where: { id: u[who].id } }), name, input, (w) => jobs.push(w())) as Promise<string>;
const see = async (who: string) => state.loadState(await db.user.findUniqueOrThrow({ where: { id: u[who].id } }));
const card = (listId: string, more = {}) => ({ listId, title: "Card", details: "", assigneeId: null, dueOn: null, labels: [], checklist: [], ...more });

before(async () => { execSync("npx prisma migrate deploy", { stdio: "pipe", env: process.env }); db = (await import("../src/server/db")).db; actions = await import("../src/server/actions"); state = await import("../src/server/state"); ws = await import("../src/server/workspace"); });
beforeEach(async () => {
  await db.$executeRawUnsafe(`TRUNCATE "Company", "RateLimit" CASCADE`);
  const assistant = { name: "Vera", instructions: "", greeting: "Hi", languages: ["English"], hoursFrom: "09:00", hoursTo: "18:00", when: "ALWAYS", handoverWords: "", mayBookViewings: true, maySendListings: true, voice: "", knowledge: [] };
  const [a, b] = await Promise.all(["a", "b"].map((name) => db.company.create({ data: { name, assistant, rooms: { create: { name: "Everyone", everyone: true } } } })));
  for (const [key, role] of [["owner", "OWNER"], ["agent", "AGENT"], ["agent2", "AGENT"], ["accountant", "ACCOUNTANT"], ["stranger", "OWNER"]] as const) u[key] = await db.user.create({ data: { companyId: key === "stranger" ? b.id : a.id, name: `${key} person`, email: `${key}@ws.test`, passwordHash: "x", mustChangePassword: false, role } });
});
after(() => db.$disconnect());

test("team chat: only the people in it read it, not even the owner", async () => {
  const everyone = (await see("agent")).rooms[0].id;
  await run("agent", "sendToRoom", { roomId: everyone, body: "hello all" });
  assert.deepEqual([(await see("owner")).rooms[0].unread, (await see("agent")).rooms[0].unread, (await see("stranger")).rooms[0].unread], [1, 0, 0]);
  await run("owner", "readRoom", { roomId: everyone }); assert.equal((await see("owner")).rooms[0].unread, 0);
  const direct = await run("agent", "openDirect", { userId: u.agent2.id });
  assert.equal(await run("agent2", "openDirect", { userId: u.agent.id }), direct);
  await run("agent2", "sendToRoom", { roomId: direct, body: "just for you" });
  assert.equal((await ws.loadFeed(u.agent, "room", direct)).items[0].body, "just for you");
  for (const who of ["owner", "accountant", "stranger"]) {
    assert.ok(!JSON.stringify(await see(who)).includes("just for you"));
    await assert.rejects(ws.loadFeed(u[who], "room", direct), /not found/);
    await assert.rejects(run(who, "sendToRoom", { roomId: direct, body: "x" }), /no longer exists/);
  }
  await assert.rejects(run("agent", "openDirect", { userId: u.stranger.id }), /no longer exists/);
  await assert.rejects(run("agent", "createRoom", { name: "Group", memberIds: [u.stranger.id] }), /no longer exists/);
  const group = await run("agent", "createRoom", { name: "Group", memberIds: [u.agent2.id] });
  await assert.rejects(run("owner", "addToRoom", { roomId: group, userId: u.owner.id }), /no longer exists/);
  await assert.rejects(run("agent", "addToRoom", { roomId: direct, userId: u.owner.id }), /Nobody can be added/);
  await run("agent2", "leaveRoom", { roomId: group }); await assert.rejects(ws.loadFeed(u.agent2, "room", group), /not found/);
  await run("agent", "leaveRoom", { roomId: group }); assert.equal(await db.room.count({ where: { id: group } }), 0);
});
test("boards: lists, cards in order, comments, and nothing for another company", async () => {
  const id = await run("agent", "saveBoard", { name: "Marketing" });
  const board = async (who = "owner") => (await see(who)).boards[0];
  const [todo, doing] = (await board()).lists;
  const [a, b, c] = [await run("agent", "saveCard", card(todo.id, { title: "A" })), await run("agent", "saveCard", card(todo.id, { title: "B" })), await run("owner", "saveCard", card(todo.id, { title: "C", labels: ["red", "red"], checklist: [{ id: "1", text: "x", done: true }], assigneeId: u.agent2.id, dueOn: "2027-01-01" }))];
  const names = async () => (await board()).lists.map((l) => l.cards.map((x) => x.title).join(""));
  await run("agent", "moveCard", { id: c, listId: todo.id, beforeId: a }); assert.deepEqual(await names(), ["CAB", "", ""]);
  await run("agent", "moveCard", { id: a, listId: doing.id, beforeId: null }); await run("agent", "moveCard", { id: b, listId: doing.id, beforeId: a }); assert.deepEqual(await names(), ["C", "BA", ""]);
  await run("agent2", "commentCard", { id: c, body: "done soon" });
  assert.deepEqual([(await board()).lists[0].cards[0].comments, (await board()).lists[0].cards[0].labels.length], [1, 1]);
  await assert.rejects(run("agent", "deleteList", { id: todo.id }), /Move or delete/);
  await run("agent", "moveList", { id: todo.id, by: 1 }); assert.deepEqual((await board()).lists.map((l) => l.name), ["Doing", "To do", "Done"]);
  assert.equal((await see("stranger")).boards.length, 0);
  for (const [name, input] of [["moveCard", { id: a, listId: todo.id, beforeId: null }], ["commentCard", { id: a, body: "x" }], ["deleteBoard", { id }], ["saveCard", card(todo.id)], ["deleteCard", { id: a }]] as const) await assert.rejects(run("stranger", name, input), /no longer exists/, name);
  assert.equal((await ws.loadFeed(u.stranger, "card", c)).items.length, 0);
  await assert.rejects(run("agent2", "deleteBoard", { id }), /owner or a manager/);
  await run("agent", "deleteBoard", { id }); assert.equal(await db.card.count(), 0);
});
test("tickets: for the writer, the worker and managers", async () => {
  const make = (more = {}) => ({ title: "Printer broken", details: "", kind: "IT", priority: "HIGH", assigneeId: null, ...more });
  const id = await run("agent", "saveTicket", make()); await run("agent", "saveTicket", make());
  assert.deepEqual((await see("agent")).tickets.map((t) => t.number).sort(), [1, 2]);
  assert.equal((await see("agent2")).tickets.length, 0); assert.equal((await see("owner")).tickets.length, 2); assert.equal((await see("stranger")).tickets.length, 0);
  await assert.rejects(run("agent2", "setTicketStatus", { id, status: "CLOSED" }), /no longer exists/);
  await run("owner", "saveTicket", { ...make({ assigneeId: u.agent2.id }), id });
  await run("agent2", "commentTicket", { id, body: "secret detail" });
  assert.equal((await ws.loadFeed(u.accountant, "ticket", id)).items.length, 0); assert.equal((await ws.loadFeed(u.agent, "ticket", id)).items.length, 1);
  await run("agent2", "setTicketStatus", { id, status: "CLOSED" }); assert.ok((await see("agent")).tickets.find((t) => t.id === id)!.closedAt);
  await run("agent2", "setTicketStatus", { id, status: "OPEN" }); await run("owner", "deactivateUser", { id: u.agent2.id, handTo: u.agent.id });
  assert.equal((await db.ticket.findUniqueOrThrow({ where: { id } })).assigneeId, u.agent.id);
});
test("the AI remembers in one chat only, and uses it", async () => {
  await run("agent", "connectWhatsApp", { number: "+971500000001" }); await run("agent", "setMyAi", { aiMode: "AUTO" });
  const clientId = await run("agent", "addClient", { name: "Layla Nasser", phone: "+971501112233", email: "", kind: "BUYER", nationality: "", language: "English", agentId: u.agent.id, notes: "", optIn: true });
  const chatId = await run("agent", "openChat", { clientId });
  let body = "";
  globalThis.fetch = (async (_: string, init: { body: string }) => { body = init.body; return Response.json({ choices: [{ message: { content: null, tool_calls: [{ id: "c", type: "function", function: { name: "remember", arguments: JSON.stringify({ facts: ["Moves in March", "Moves in March", "Pays cash"], message_to_client: "Noted! Which area do you like?" }) } }] } }] }); }) as unknown as typeof fetch;
  const ask = async () => { await run("agent", "testClientMessage", { chatId, body: "We move in March" }); await Promise.all(jobs.splice(0)); };
  await ask();
  let chat = (await see("agent")).chats[0];
  assert.equal(chat.last!.body, "Noted! Which area do you like?");
  assert.ok(body.includes("property consultant") && body.includes("Oqood") && !body.includes("Your notes from earlier"));
  await run("agent", "addMemory", { chatId, text: "Layla has two children" }); await ask();
  assert.match(body, /Your notes from earlier[\s\S]*Pays cash/); assert.match(body, /\[client\] has two children/);
  assert.ok(!JSON.stringify(await see("owner")).includes("Pays cash"));
  await assert.rejects(run("owner", "addMemory", { chatId, text: "xx" }), /only its owner/);
  chat = (await see("agent")).chats[0]; await run("agent", "forgetMemory", { chatId, id: chat.memory.find((m) => m.text === "Pays cash")!.id });
  assert.ok(!(await see("agent")).chats[0].memory.some((m) => m.text === "Pays cash"));
});
