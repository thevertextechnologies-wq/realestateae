/** The WhatsApp side without a real phone. Same database rules as api.test.ts. */
import { execSync } from "node:child_process";
import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import type { User } from "../src/generated/prisma/client";

const url = process.env.TEST_DATABASE_URL ?? "";
if (!/@(localhost|127\.0\.0\.1)[:/]/.test(url)) throw new Error("TEST_DATABASE_URL must be a local database: the tests delete everything in it");
process.env.ELEVENLABS_TEXT = "off";
process.env.DATABASE_URL = process.env.DIRECT_URL = url;
process.env.WHATSAPP_SECRET = "a test secret with more than 32 characters";
process.env.OPENROUTER_API_KEY = process.env.ELEVENLABS_API_KEY = "";

let db: typeof import("../src/server/db").db, keys: typeof import("../src/server/whatsapp/keys"), inbox: typeof import("../src/server/whatsapp/inbox"), outbox: typeof import("../src/server/whatsapp/outbox"), link: typeof import("../src/server/whatsapp/link"), actions: typeof import("../src/server/actions"), state: typeof import("../src/server/state");
const u: Record<string, User> = {};
const run = async (who: string, name: string, input: object) => actions.runAction((await db.user.findUniqueOrThrow({ where: { id: u[who].id } })), name, input, () => {}) as Promise<string>;
const see = async (who: string) => state.loadState(await db.user.findUniqueOrThrow({ where: { id: u[who].id } }));
const arrive = (who: string, more: object = {}) => inbox.saveArrived(u[who].id, { phone: "+971501112233", name: "Sara", waId: "W" + Math.random(), fromMe: false, body: "Hello", at: new Date(), ...more });
const goLive = async (who: string, number: string) => { await run(who, "linkWhatsApp", { confirm: true }); return link.linked(u[who].id, number); };
const addClient = (who: string, phone = "+971501112233") => run(who, "addClient", { name: "Sara Ali", phone, email: "", kind: "BUYER", nationality: "", language: "English", agentId: u[who].id, notes: "", optIn: false });

before(async () => { execSync("npx prisma migrate deploy", { stdio: "pipe", env: process.env });
  db = (await import("../src/server/db")).db; keys = await import("../src/server/whatsapp/keys"); inbox = await import("../src/server/whatsapp/inbox"); outbox = await import("../src/server/whatsapp/outbox"); link = await import("../src/server/whatsapp/link"); actions = await import("../src/server/actions"); state = await import("../src/server/state");
});
beforeEach(async () => {
  await db.$executeRawUnsafe(`TRUNCATE "Company", "RateLimit", "WhatsAppServer" CASCADE`);
  const assistant = { name: "Vera", greeting: "Hi", languages: ["English"], hoursFrom: "09:00", hoursTo: "18:00", when: "ALWAYS", handoverWords: "", mayBookViewings: true, maySendListings: true, voice: "", knowledge: [] };
  const company = await db.company.create({ data: { name: "a", assistant } });
  for (const [key, role] of [["owner", "OWNER"], ["agent", "AGENT"], ["agent2", "AGENT"]] as const) u[key] = await db.user.create({ data: { companyId: company.id, name: key, email: `${key}@wa.test`, passwordHash: "x", mustChangePassword: false, role } });
});
after(() => db.$disconnect());

test("the login of a phone is encrypted and bound to its owner", async () => {
  await keys.writeKeys(u.agent.id, { creds: "very-secret-login", "session:1": "s" });
  const row = await db.whatsAppKey.findFirstOrThrow({ where: { name: "creds" } });
  assert.ok(!Buffer.from(row.value).toString("latin1").includes("very-secret"));
  assert.equal((await keys.readKeys(u.agent.id, ["creds"])).get("creds"), "very-secret-login");
  await db.whatsAppKey.create({ data: { userId: u.agent2.id, name: "creds", value: row.value } });
  await assert.rejects(keys.readKeys(u.agent2.id, ["creds"]));
  await keys.writeKeys(u.agent.id, { "session:1": null });
  assert.equal((await keys.readKeys(u.agent.id, ["session:1"])).size, 0);
  await goLive("agent", "971500000001");
  await run("agent", "disconnectWhatsApp", {}); await link.unlinked(u.agent.id);
  assert.equal(await db.whatsAppKey.count({ where: { userId: u.agent.id } }), 0);
});
test("the QR code is only for its own user and does not stay", async () => {
  await run("agent", "linkWhatsApp", { confirm: true });
  await link.setLink(u.agent.id, "SCAN", { qr: "data:qr" });
  assert.equal((await see("agent")).link.qr, "data:qr");
  assert.ok(!JSON.stringify(await see("owner")).includes("data:qr"));
  await link.linked(u.agent.id, "971500000001");
  assert.equal((await db.whatsAppLink.findFirstOrThrow()).qr, null);
  assert.deepEqual((await see("agent")).users.find((x) => x.id === u.agent.id)!.whatsapp.live, true);
  await run("agent2", "linkWhatsApp", { confirm: true });
  assert.match((await link.linked(u.agent2.id, "971500000001"))!, /another person/);
});
test("a stranger's message is never saved, and only the user sees the number", async () => {
  await goLive("agent", "971500000001");
  assert.equal(await arrive("agent", { body: "family secret" }), null);
  assert.equal(await inbox.isKnown(u.agent.id, "+971501112233"), false);
  assert.equal(await db.message.count(), 0);
  const [sender] = (await see("agent")).senders;
  assert.deepEqual([sender.phone, sender.name], ["+971501112233", "Sara"]);
  for (const who of ["owner", "agent2"]) assert.equal((await see(who)).senders.length, 0);
  await assert.rejects(run("agent2", "addSender", { id: sender.id, name: "Sara", kind: "BUYER", language: "" }), /no longer exists/);
  const chatId = await run("agent", "addSender", { id: sender.id, name: "Sara", kind: "BUYER", language: "Arabic" });
  await run("agent", "sendMessage", { chatId, body: "Hi Sara" });
  assert.equal((await arrive("agent"))!.chatId, chatId);
  await run("agent", "hideSender", { id: "x" });
});
test("a business number adds new people by itself", async () => {
  await goLive("agent", "971500000001"); await run("agent", "setAutoAdd", { on: true });
  assert.ok((await arrive("agent"))!.answer);
  const now = await see("agent");
  assert.deepEqual([now.clients[0].name, now.clients[0].agentId, now.senders.length], ["Sara", u.agent.id, 0]);
});
test("two users who talk to the same client never see each other's chat", async () => {
  await addClient("agent"); await goLive("agent", "971500000001"); await goLive("agent2", "971500000002"); await goLive("owner", "971500000003");
  const a = await arrive("agent", { body: "only for agent one" }), b = await arrive("agent2", { body: "only for agent two" });
  assert.notEqual(a!.chatId, b!.chatId);
  const all = { agent: JSON.stringify(await see("agent")), agent2: JSON.stringify(await see("agent2")), owner: JSON.stringify(await see("owner")) };
  assert.ok(all.agent.includes("agent one") && !all.agent.includes("agent two"));
  assert.ok(all.agent2.includes("agent two") && !all.agent2.includes("agent one"));
  assert.ok(!/agent (one|two)/.test(all.owner));
});
test("messages: once, also from the phone, and the AI stops when a person wrote there", async () => {
  await addClient("agent"); await goLive("agent", "971500000001"); await run("agent", "setMyAi", { aiMode: "AUTO" });
  assert.ok(await arrive("agent", { waId: "SAME" }));
  assert.equal(await arrive("agent", { waId: "SAME" }), null);
  const mine = await arrive("agent", { fromMe: true, body: "from my phone" });
  assert.equal(mine!.answer, false);
  const chat = (await see("agent")).chats[0];
  assert.deepEqual([chat.last!.author, chat.last!.delivery, !!chat.handover, chat.unread], ["PERSON", "SENT", true, 0]);
  assert.equal(await arrive("agent", { fromMe: true, phone: "+971509998877" }), null);
  await assert.rejects(run("agent", "testClientMessage", { chatId: chat.id, body: "x" }), /real phone is linked/);
  await assert.rejects(run("agent", "testMissedCall", { chatId: chat.id }), /real phone is linked/);
});
test("what was played in test mode is no permission and never goes out", async () => {
  const clientId = await addClient("agent");
  await run("agent", "connectWhatsApp", { number: "+971500000001" });
  const chatId = await run("agent", "openChat", { clientId });
  await run("agent", "testClientMessage", { chatId, body: "played" }); await run("agent", "sendMessage", { chatId, body: "played answer" });
  await goLive("agent", "971500000001");
  assert.equal((await outbox.nextMessages([u.agent.id])).length, 0);
  await assert.rejects(run("agent", "sendMessage", { chatId, body: "hi" }), /not agreed/);
  await arrive("agent");
  await run("agent", "sendMessage", { chatId, body: "hi" });
  await link.linked(u.agent.id, "971500000001");
  assert.equal((await db.chat.findFirstOrThrow()).clientWrote, true);
});
test("sending: once, in order, only for the own phone, and nothing after unlinking", async () => {
  await addClient("agent"); await goLive("agent", "971500000001");
  const { chatId } = (await arrive("agent"))!;
  await run("agent", "sendMessage", { chatId, body: "one" }); await run("agent", "sendMessage", { chatId, body: "two" });
  assert.equal((await outbox.nextMessages([u.agent2.id])).length, 0);
  const [one, two] = await outbox.nextMessages([u.agent.id]);
  assert.deepEqual([one.body, two.body], ["one", "two"]);
  assert.deepEqual((await Promise.all([outbox.claim(one.id, "A"), outbox.claim(one.id, "B")])).filter(Boolean).length, 1);
  await outbox.releaseStuck(u.agent.id);
  const again = (await outbox.nextMessages([u.agent.id]))[0];
  assert.ok(again.waId === "A" || again.waId === "B");
  await outbox.claim(again.id, again.waId!); await outbox.setDelivery(again.id, "SENT");
  await inbox.saveDelivery(u.agent2.id, again.waId!, "READ");
  assert.equal((await db.message.findUniqueOrThrow({ where: { id: again.id } })).delivery, "SENT");
  await inbox.saveDelivery(u.agent.id, again.waId!, "READ"); await inbox.saveDelivery(u.agent.id, again.waId!, "DELIVERED");
  assert.equal((await db.message.findUniqueOrThrow({ where: { id: again.id } })).delivery, "READ");
  await run("agent", "disconnectWhatsApp", {});
  assert.equal(await outbox.claim(two.id, "C"), false);
  assert.equal((await db.message.findUniqueOrThrow({ where: { id: two.id } })).delivery, "FAILED");
  assert.equal(await arrive("agent"), null);
});
test("unlinking empties the inbox but keeps the data, and linking again brings the chats back", async () => {
  await addClient("agent"); await goLive("agent", "971500000001");
  const { chatId } = (await arrive("agent"))!; await arrive("agent", { phone: "+971501119999" });
  const before = await see("agent");
  assert.deepEqual([before.chats.length, before.senders.length], [1, 1]);
  await run("agent", "disconnectWhatsApp", {}); await link.unlinked(u.agent.id);
  const off = await see("agent");
  assert.deepEqual([off.chats.length, off.senders.length, off.clients.length], [0, 0, 1]);
  await assert.rejects(state.loadMessages(await db.user.findUniqueOrThrow({ where: { id: u.agent.id } }), chatId), /not found/);
  await assert.rejects(run("agent", "openChat", { clientId: off.clients[0].id }), /Link your WhatsApp/);
  assert.equal(await db.message.count(), 1);
  await goLive("agent", "971500000001");
  assert.equal((await see("agent")).chats[0].id, chatId);
});
test("every number has its own chats", async () => {
  await addClient("agent"); await goLive("agent", "971500000001");
  const first = (await arrive("agent", { body: "to number one" }))!; await arrive("agent", { phone: "+971501119999" });
  await run("agent", "sendMessage", { chatId: first.chatId, body: "waiting" });
  await run("agent", "disconnectWhatsApp", {}); await link.unlinked(u.agent.id);
  await goLive("agent", "971500000002");
  let now = await see("agent");
  assert.deepEqual([now.chats.length, now.senders.length, now.clients.length], [0, 0, 1]);
  const me = await db.user.findUniqueOrThrow({ where: { id: u.agent.id } });
  await assert.rejects(state.loadMessages(me, first.chatId), /not found/);
  await assert.rejects(run("agent", "sendMessage", { chatId: first.chatId, body: "x" }), /another WhatsApp number/);
  // Even a message that got stuck must not leave from the wrong number.
  await db.message.updateMany({ where: { chatId: first.chatId, author: "PERSON" }, data: { delivery: "SENDING" } }); await outbox.releaseStuck(u.agent.id);
  await db.message.updateMany({ where: { chatId: first.chatId, author: "PERSON" }, data: { delivery: "PENDING" } });
  assert.equal((await outbox.nextMessages([u.agent.id])).length, 0);
  const { unanswered } = await import("../src/server/answer");
  assert.equal((await unanswered(u.agent.id, new Date(0))).length, 0);
  const second = (await arrive("agent", { body: "to number two" }))!;
  assert.notEqual(second.chatId, first.chatId);
  await run("agent", "disconnectWhatsApp", {}); await link.unlinked(u.agent.id); await goLive("agent", "971500000001");
  now = await see("agent");
  assert.deepEqual([now.chats.map((c) => c.id), now.senders.length], [[first.chatId], 1]);
});
test("chats from before numbers were kept go only to the phone that knows them", async () => {
  await addClient("agent"); await addClient("agent", "+971501112244"); await goLive("agent", "971500000001");
  const a = (await arrive("agent", { waId: "OLD-A" }))!, b = (await arrive("agent", { phone: "+971501112244", waId: "OLD-B" }))!;
  await run("agent", "disconnectWhatsApp", {}); await link.unlinked(u.agent.id);
  await db.chat.updateMany({ data: { number: "" } });
  const old = (phone: string, waId: string) => inbox.saveHistory(u.agent.id, [{ phone, name: "x", messages: [{ waId, fromMe: false, body: "Hello", at: new Date() }] }]);
  // The other phone of the talk has the same message, but in a chat with someone else.
  await goLive("agent", "971501112233"); await old("+971501112244", "OLD-A");
  assert.ok(!(await see("agent")).chats.some((c) => [a.chatId, b.chatId].includes(c.id)));
  await run("agent", "disconnectWhatsApp", {}); await link.unlinked(u.agent.id); await goLive("agent", "971500000001");
  const early = (await arrive("agent", { body: "I am early" }))!;
  await old("+971501112233", "OLD-A");
  const chats = (await see("agent")).chats.map((c) => c.id);
  assert.deepEqual(new Set(chats), new Set([early.chatId, b.chatId]));
  assert.deepEqual((await db.message.findMany({ where: { chatId: early.chatId } })).length, 2);
});
test("missed calls, and a link that ends when someone leaves", async () => {
  await addClient("agent"); await goLive("agent", "971500000001"); await run("agent", "setMyAi", { aiCalls: true });
  assert.ok(await inbox.saveMissedCall(u.agent.id, "+971501112233", true));
  assert.equal((await outbox.nextMessages([u.agent.id])).length, 1);
  assert.equal(await inbox.saveMissedCall(u.agent.id, "+971501112233", false), null);
  assert.equal((await see("agent")).calls.length, 2);
  assert.equal((await see("owner")).calls.length, 0);
  await run("owner", "deactivateUser", { id: u.agent.id, handTo: u.agent2.id });
  assert.equal((await db.whatsAppLink.findFirstOrThrow()).status, "STOPPING");
  assert.equal((await outbox.nextMessages([u.agent.id])).length, 0);
  assert.equal((await see("owner")).calls.length, 2);
});
test("only one WhatsApp server at a time", async () => {
  assert.equal(await link.serverOnline(), false);
  assert.deepEqual([await link.holdLease("a"), await link.holdLease("b"), await link.holdLease("a"), await link.serverOnline()], [true, false, true, true]);
  await link.dropLease("b"); assert.equal(await link.serverOnline(), true);
  await link.dropLease("a"); assert.equal(await link.holdLease("b"), true);
});
test("what a WhatsApp message becomes", async () => {
  const { contentOf, opusSeconds } = await import("../src/server/whatsapp/content");
  assert.equal(contentOf({ conversation: " hi " })!.body, "hi");
  assert.equal(contentOf({ imageMessage: { caption: "my flat" } })!.body, "Photo: my flat");
  assert.equal(contentOf({ reactionMessage: { text: "x" } }), null);
  assert.deepEqual(contentOf({ audioMessage: { seconds: 4, mimetype: "text/html" } })!.voice, { mime: "audio/ogg; codecs=opus", seconds: 4 });
  const page = Buffer.alloc(30); page.write("OggS"); page.writeBigUInt64LE(BigInt(144000), 6);
  assert.equal(opusSeconds(page), 3);
});
test("old chats come in when the phone is linked, and the AI stays careful there", async () => {
  const day = 86_400_000, line = (n: number, fromMe: boolean, body: string) => ({ waId: `H${n}`, fromMe, body, at: new Date(Date.now() - n * day) });
  const old = { phone: "+971501112233", name: "Sara", messages: [line(1, true, "Yes"), line(2, false, "Is it free?")] };
  assert.equal(await inbox.saveHistory(u.agent.id, [old]), 0); // not linked
  await goLive("agent", "971500000001"); await run("agent", "setMyAi", { aiMode: "AUTO" });
  // Only clients: a stranger is a name to add, and nothing they wrote is kept.
  assert.equal(await inbox.saveHistory(u.agent.id, [old]), 0);
  assert.deepEqual([(await see("agent")).senders.map((x) => x.name), await db.message.count(), await db.client.count()], [["Sara"], 0, 0]);
  await run("agent", "setAutoAdd", { on: true });
  assert.equal(await inbox.saveHistory(u.agent.id, [old]), 1); assert.equal(await inbox.saveHistory(u.agent.id, [old]), 1);
  const [chat] = await db.chat.findMany({ include: { messages: { orderBy: { at: "asc" } }, client: true } });
  assert.deepEqual(chat.messages.map((m) => [m.author, m.body]), [["CLIENT", "Is it free?"], ["PERSON", "Yes"]]);
  assert.deepEqual([chat.client.name, chat.aiMode, chat.clientWrote, chat.unread, chat.client.optIn], ["Sara", "SUGGEST", true, 0, false]);
  assert.ok(Date.now() - chat.lastMessageAt.getTime() > 0.9 * day);
  assert.equal((await see("agent2")).chats.length, 0); assert.equal((await see("owner")).chats.length, 0);
  // A client from the CRM keeps the user's own AI setting.
  await run("agent", "setAutoAdd", { on: false }); await addClient("agent", "+971501112244");
  assert.equal(await inbox.saveHistory(u.agent.id, [{ ...old, phone: "+971501112244" }]), 1);
  assert.equal((await db.chat.findFirstOrThrow({ where: { client: { phone: "+971501112244" } } })).aiMode, null);
});
test("a phone with many chats and contacts is taken in with a few questions to the far database", async () => {
  await goLive("agent", "971500000001"); await run("agent", "setAutoAdd", { on: true });
  const many = Array.from({ length: 200 }, (_, i) => ({ phone: `+9715011${String(i).padStart(5, "0")}`, name: `P${i}`, messages: Array.from({ length: 60 }, (_, j) => ({ waId: `M${i}-${j}`, fromMe: j % 2 === 0, body: "Hello there", at: new Date(Date.now() - (i + 1) * 3_600_000 - j * 1000) })) }));
  assert.equal(await inbox.saveHistory(u.agent.id, many), 200);
  assert.deepEqual([await db.client.count(), await db.chat.count(), await db.message.count()], [200, 200, 200 * 50]);
  assert.equal((await db.message.findFirstOrThrow({ where: { waId: "M3-0" }, include: { chat: { include: { client: true } } } })).chat.client.name, "P3");
  const logins = Object.fromEntries(Array.from({ length: 4000 }, (_, i) => [`lid-mapping:${i}`, `value ${i}`])), began = Date.now();
  await keys.writeKeys(u.agent.id, logins); await keys.writeKeys(u.agent.id, { ...logins, "lid-mapping:7": "new", "lid-mapping:8": null });
  assert.deepEqual([...(await keys.readKeys(u.agent.id, ["lid-mapping:7", "lid-mapping:8", "lid-mapping:3999"])).values()].sort(), ["new", "value 3999"]);
  assert.ok(Date.now() - began < 5000);
});
test("clients from old chats get the name from the phone, and a name typed in the CRM stays", async () => {
  await goLive("agent", "971500000001"); await run("agent", "setAutoAdd", { on: true });
  const phone = "+971501112233", name = async () => (await db.client.findFirstOrThrow({ where: { phone } })).name, call = (n: string, own: boolean, p = phone) => inbox.saveNames(u.agent.id, [{ phone: p, name: n, own }]);
  await inbox.saveHistory(u.agent.id, [{ phone, name: "", messages: [{ waId: "a", fromMe: false, body: "Hi", at: new Date() }] }]);
  assert.equal(await name(), phone); assert.equal(await inbox.hasUnnamed(u.agent.id), true);
  await call("osama_89", false); assert.equal(await name(), "osama_89");
  await call("Osama", true); await call("other", false); assert.equal(await name(), "Osama");
  await db.client.updateMany({ data: { name: "Mr Osama", createdAt: new Date(Date.now() - 86_400_000) } });
  assert.equal(await call("Osama", true), 0); assert.equal(await call("Stranger", true, "+971501119999"), 0);
  assert.deepEqual([await name(), await db.client.count(), await inbox.hasUnnamed(u.agent.id)], ["Mr Osama", 1, false]);
});
test("after a restart the AI finds only what is still waiting for its answer", async () => {
  const { unanswered } = await import("../src/server/answer"), hourAgo = new Date(Date.now() - 3_600_000);
  await addClient("agent"); await goLive("agent", "971500000001"); await run("agent", "setMyAi", { aiMode: "AUTO" });
  const { chatId } = (await arrive("agent"))!, last = (await arrive("agent"))!;
  const find = async (who = "agent", since = hourAgo) => (await unanswered(u[who].id, since)).map((m) => m.messageId);
  assert.deepEqual(await find(), [last.messageId]);
  assert.deepEqual(await find("owner"), []);
  assert.deepEqual(await find("agent", new Date(Date.now() + 1000)), [], "from before the phone was linked");
  await db.chat.update({ where: { id: chatId }, data: { handover: "the AI took too long" } });
  assert.equal((await find()).length, 1);
  await db.chat.update({ where: { id: chatId }, data: { handover: "the client asked for a person" } });
  assert.deepEqual(await find(), []);
  await db.chat.update({ where: { id: chatId }, data: { handover: null } });
  await run("agent", "sendMessage", { chatId, body: "I am here" });
  assert.deepEqual(await find(), []);
  const next = (await arrive("agent"))!, later = async () => (await unanswered(u.agent.id, hourAgo, false)).map((m) => m.messageId);
  assert.deepEqual([await find(), await later()], [[], []], "a person is writing here");
  await db.message.updateMany({ where: { author: "PERSON" }, data: { at: new Date(Date.now() - 11 * 60_000) } });
  assert.deepEqual(await later(), [next.messageId], "left alone, so the AI goes on");
});
