/** Brings what happens on a linked phone into the CRM. Only chats with CRM clients are kept. */
import type { Delivery } from "@/generated/prisma/client";
import { canOpen } from "@/lib/config";
import { cleanPhone } from "@/lib/phone";
import { lock, missedCall, personReplied, receive, type Sound } from "../answer";
import { db, type Tx } from "../db";

export type Arrived = { phone: string; name: string; waId: string; fromMe: boolean; body: string; sound?: Sound; at: Date };
type Me = { id: string; companyId: string; whatsappNumber: string | null };
const everything = { client: true, user: true, company: true } as const;

/** Which of the user's numbers this belongs to: every number has its own chats. */
const numberOf = (me: Me) => me.whatsappNumber ?? "";
/** The client with this number, or null for a stranger. A stranger's message is never saved. */
async function clientOf(tx: Tx, userId: string, phone: string, name: string, fromMe: boolean) {
  const me = await tx.user.findUniqueOrThrow({ where: { id: userId } });
  const known = await tx.client.findUnique({ where: { companyId_phone: { companyId: me.companyId, phone } } });
  // A colleague may have added this person meanwhile.
  if (known) await tx.unknownSender.deleteMany({ where: { userId, phone } });
  if (known || fromMe) return { me, client: known };
  const label = name.trim().slice(0, 100);
  if (me.whatsappAutoAdd && canOpen(me.role, "/clients")) return { me, client: await tx.client.create({ data: { companyId: me.companyId, agentId: me.id, name: label.length > 1 ? label : phone, phone, kind: "BUYER", notes: "Added by itself: wrote on WhatsApp" } }) };
  await tx.unknownSender.upsert({ where: { userId_phone_number: { userId, phone, number: numberOf(me) } }, create: { userId, phone, number: numberOf(me), name: label }, update: { at: new Date(), ...(label ? { name: label } : {}) } });
  return { me, client: null };
}
const chatOf = (tx: Tx, me: Me, clientId: string) => tx.chat.upsert({ where: { userId_clientId_number: { userId: me.id, clientId, number: numberOf(me) } }, create: { companyId: me.companyId, userId: me.id, clientId, number: numberOf(me) }, update: {}, include: everything });

/** Runs `work` for a phone number inside the company's lock. */
async function inCompany<T>(userId: string, work: (tx: Tx) => Promise<T>) {
  const { companyId } = await db.user.findUniqueOrThrow({ where: { id: userId }, select: { companyId: true } });
  return db.$transaction(async (tx) => { await lock(tx, companyId); return work(tx); }, { timeout: 20_000, maxWait: 15_000 });
}

/** Whether to download a voice message: strangers' messages are not even fetched. */
export async function isKnown(userId: string, number: string) {
  const phone = cleanPhone(number), me = await db.user.findUnique({ where: { id: userId } });
  if (!phone || !me) return false;
  return (me.whatsappAutoAdd && canOpen(me.role, "/clients")) || !!(await db.client.findUnique({ where: { companyId_phone: { companyId: me.companyId, phone } } }));
}

/** Null when nothing was saved. `answer` is true for a new message from the client. */
export async function saveArrived(userId: string, m: Arrived): Promise<{ chatId: string; messageId: string; answer: boolean } | null> {
  const phone = cleanPhone(m.phone);
  if (!phone || !m.body) return null;
  return inCompany(userId, async (tx) => {
    const { me, client } = await clientOf(tx, userId, phone, m.name, m.fromMe);
    if (!client || !me.whatsappLive) return null;
    const chat = await chatOf(tx, me, client.id);
    if (await tx.message.findUnique({ where: { chatId_waId: { chatId: chat.id, waId: m.waId } } })) return null;
    const extra = { waId: m.waId, at: m.at };
    const messageId = m.fromMe ? await personReplied(tx, chat, m.body, { ...extra, delivery: "SENT", sound: m.sound }) : await receive(tx, chat.id, m.body, m.sound, extra);
    return { chatId: chat.id, messageId, answer: !m.fromMe };
  });
}

/** How far back old chats are brought in when a phone is linked. */
export const HISTORY = { days: 90, chats: 200, messages: 50 };
/**
 * Chats from before numbers were kept have none. They belong to this phone when it knows one of their messages, in the
 * chat with the same person. All of them came from one phone, so then all of them are its chats.
 */
async function adopt(tx: Tx, me: Me, chats: OldChat[]) {
  const number = numberOf(me), userId = me.id, phoneOf = new Map(chats.flatMap((c) => c.messages.map((m) => [m.waId, c.phone] as const)));
  if (!number || !phoneOf.size || !(await tx.chat.findFirst({ where: { userId, number: "" }, select: { id: true } }))) return;
  const known = await tx.message.findMany({ where: { waId: { in: [...phoneOf.keys()] }, chat: { userId, number: "" } }, select: { waId: true, chat: { select: { client: { select: { phone: true } } } } } });
  if (!known.some((m) => phoneOf.get(m.waId!) === m.chat.client.phone)) return;
  const lost = await tx.chat.findMany({ where: { userId, number: "" } }), begun = new Map((await tx.chat.findMany({ where: { userId, number, clientId: { in: lost.map((c) => c.clientId) } } })).map((c) => [c.clientId, c]));
  for (const c of lost) {
    const now = begun.get(c.clientId);
    if (!now) continue;
    // Somebody wrote before the old chats arrived: both become one.
    await tx.$executeRaw`UPDATE "Message" m SET "chatId" = ${now.id} WHERE m."chatId" = ${c.id} AND NOT EXISTS (SELECT 1 FROM "Message" x WHERE x."chatId" = ${now.id} AND x."waId" = m."waId")`;
    await tx.aiRun.updateMany({ where: { chatId: c.id }, data: { chatId: now.id } });
    await tx.chat.update({ where: { id: now.id }, data: { aiMode: now.aiMode ?? c.aiMode, clientWrote: now.clientWrote || c.clientWrote, memory: [...(c.memory as object[]), ...(now.memory as object[])] } });
    await tx.chat.delete({ where: { id: c.id } });
  }
  await tx.chat.updateMany({ where: { userId, number: "" }, data: { number } });
  const again = await tx.unknownSender.findMany({ where: { userId, number }, select: { phone: true } });
  await tx.unknownSender.deleteMany({ where: { userId, number: "", phone: { in: again.map((x) => x.phone) } } });
  await tx.unknownSender.updateMany({ where: { userId, number: "" }, data: { number } });
}
export type OldChat = { phone: string; name: string; messages: { waId: string; fromMe: boolean; body: string; at: Date }[] };
/**
 * The chats from before the phone was linked, all at once: the database is far away. Nobody answers these messages,
 * and a stranger's are not kept. Returns how many chats were saved.
 */
export async function saveHistory(userId: string, chats: OldChat[]) {
  const byPhone = new Map<string, OldChat>();
  for (const c of chats) {
    const phone = cleanPhone(c.phone);
    if (phone && c.messages.length) byPhone.set(phone, { phone, name: c.name.trim().slice(0, 100) || (byPhone.get(phone)?.name ?? ""), messages: [...(byPhone.get(phone)?.messages ?? []), ...c.messages] });
  }
  const old = [...byPhone.values()].map((c) => ({ ...c, messages: c.messages.sort((a, b) => a.at.getTime() - b.at.getTime()).slice(-HISTORY.messages) }));
  const wrote = (c: OldChat) => c.messages.some((m) => !m.fromMe), last = (c: OldChat) => c.messages.at(-1)!.at;
  if (!old.length) return 0;
  return inCompany(userId, async (tx) => {
    const me = await tx.user.findUniqueOrThrow({ where: { id: userId } }), { companyId } = me, all = me.whatsappAutoAdd && canOpen(me.role, "/clients");
    if (!me.whatsappLive) return 0;
    const number = numberOf(me), mine = old.filter((c) => c.phone !== number);
    await adopt(tx, me, mine);
    const phones = mine.map((c) => c.phone);
    const known = new Set((await tx.client.findMany({ where: { companyId, phone: { in: phones } }, select: { phone: true } })).map((c) => c.phone)), strangers = mine.filter((c) => !known.has(c.phone));
    if (all) await tx.client.createMany({ data: strangers.map((c) => ({ companyId, agentId: me.id, name: c.name.length > 1 ? c.name : c.phone, phone: c.phone, kind: "BUYER" as const, notes: "Added by itself: an old WhatsApp chat" })), skipDuplicates: true });
    else await tx.unknownSender.createMany({ data: strangers.filter(wrote).map((c) => ({ userId, number, phone: c.phone, name: c.name, at: last(c) })), skipDuplicates: true });
    const clients = new Map((await tx.client.findMany({ where: { companyId, phone: { in: phones } }, select: { id: true, phone: true } })).map((c) => [c.phone, c.id])), kept = mine.filter((c) => clients.has(c.phone));
    if (!kept.length) return 0;
    // Old chats may be private ones, so the AI does not answer there by itself until the user wants it.
    await tx.chat.createMany({ data: kept.map((c) => ({ companyId, userId, number, clientId: clients.get(c.phone)!, lastMessageAt: last(c), ...(known.has(c.phone) ? {} : { aiMode: me.aiMode === "OFF" ? "OFF" as const : "SUGGEST" as const }) })), skipDuplicates: true });
    const ids = new Map((await tx.chat.findMany({ where: { userId, number, clientId: { in: [...clients.values()] } }, select: { id: true, clientId: true } })).map((c) => [c.clientId, c.id])), idOf = (c: OldChat) => ids.get(clients.get(c.phone)!)!;
    await tx.message.createMany({ data: kept.flatMap((c) => c.messages.map((m) => ({ chatId: idOf(c), waId: m.waId, author: m.fromMe ? "PERSON" as const : "CLIENT" as const, body: m.body, at: m.at, delivery: m.fromMe ? "SENT" as const : null }))), skipDuplicates: true });
    await tx.chat.updateMany({ where: { id: { in: kept.filter(wrote).map(idOf) } }, data: { clientWrote: true } });
    // Later parts of the history may bring newer messages of a chat that is already here.
    await tx.$executeRaw`UPDATE "Chat" c SET "lastMessageAt" = m.at FROM (SELECT "chatId", max("at") AS at FROM "Message" WHERE "chatId" = ANY(${kept.map(idOf)}) GROUP BY 1) m WHERE m."chatId" = c."id"`;
    return kept.length;
  });
}

const added = { startsWith: "Added by itself" };
/** Clients that came in by themselves and still show a number instead of a name. */
export async function hasUnnamed(userId: string) {
  const rows = await db.client.findMany({ where: { agentId: userId, notes: added }, select: { name: true, phone: true } });
  return rows.some((c) => c.name === c.phone);
}
/**
 * Gives those clients their name. The one from the phone's contact list also replaces the name people gave themselves,
 * as long as the client is new; later a user may have changed it. Contacts who are not clients are not kept.
 */
export async function saveNames(userId: string, contacts: { phone: string; name: string; own: boolean }[]) {
  const names = new Map(contacts.flatMap((c) => { const phone = cleanPhone(c.phone), name = c.name.trim().slice(0, 100); return phone && name.length > 1 ? [[phone, { name, own: c.own }] as const] : []; }));
  if (!names.size) return 0;
  const rows = (await db.client.findMany({ where: { agentId: userId, notes: added, phone: { in: [...names.keys()] } } })).filter((c) => { const n = names.get(c.phone)!; return n.name !== c.name && (c.name === c.phone || (n.own && c.createdAt.getTime() > Date.now() - 3_600_000)); });
  // Only if nobody changed the name meanwhile.
  if (rows.length) await db.$transaction(rows.map((c) => db.client.updateMany({ where: { id: c.id, name: c.name }, data: { name: names.get(c.phone)!.name } })));
  return rows.length;
}

/** The chat with a caller, or null for a stranger. */
export async function callChat(userId: string, number: string) {
  const phone = cleanPhone(number);
  if (!phone) return null;
  return inCompany(userId, async (tx) => {
    const { me, client } = await clientOf(tx, userId, phone, "", false);
    return client && me.whatsappLive ? chatOf(tx, me, client.id) : null;
  });
}
/** Returns the message that still needs its sound. */
export async function saveMissedCall(userId: string, number: string, fresh: boolean): Promise<string | null> {
  const phone = cleanPhone(number);
  if (!phone) return null;
  return inCompany(userId, async (tx) => {
    const { me, client } = await clientOf(tx, userId, phone, "", false);
    return client && me.whatsappLive ? missedCall(tx, await chatOf(tx, me, client.id), fresh) : null;
  });
}
export async function saveAnsweredCall(userId: string, number: string, seconds: number, at: Date) {
  const phone = cleanPhone(number);
  if (!phone) return;
  await inCompany(userId, async (tx) => {
    const { me, client } = await clientOf(tx, userId, phone, "", false);
    if (client && me.whatsappLive) await tx.call.create({ data: { companyId: me.companyId, clientId: client.id, userId, direction: "IN", channel: "WHATSAPP", outcome: "ANSWERED", seconds, at } });
  });
}

const order: Delivery[] = ["SENDING", "SENT", "DELIVERED", "READ"];
/** News about a sent message. Late news never turns "read" back into "sent". */
export async function saveDelivery(userId: string, waId: string, delivery: Delivery) {
  const from = delivery === "FAILED" ? (["SENDING", "SENT"] as Delivery[]) : order.slice(0, order.indexOf(delivery));
  await db.message.updateMany({ where: { waId, chat: { userId }, delivery: { in: from } }, data: { delivery } });
}
