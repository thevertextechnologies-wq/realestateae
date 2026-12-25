/** Brings what happens on a linked phone into the CRM. Only chats with CRM clients are kept. */
import type { Delivery } from "@/generated/prisma/client";
import { canOpen } from "@/lib/config";
import { cleanPhone } from "@/lib/phone";
import { lock, missedCall, personReplied, receive, type Sound } from "../answer";
import { db, type Tx } from "../db";

export type Arrived = { phone: string; name: string; waId: string; fromMe: boolean; body: string; sound?: Sound; at: Date };
type Me = { id: string; companyId: string };
const everything = { client: true, user: true, company: true } as const;

/** The client with this number, or null for a stranger. A stranger's message is never saved. */
async function clientOf(tx: Tx, userId: string, phone: string, name: string, fromMe: boolean) {
  const me = await tx.user.findUniqueOrThrow({ where: { id: userId } });
  const known = await tx.client.findUnique({ where: { companyId_phone: { companyId: me.companyId, phone } } });
  // A colleague may have added this person meanwhile.
  if (known) await tx.unknownSender.deleteMany({ where: { userId, phone } });
  if (known || fromMe) return { me, client: known };
  const label = name.trim().slice(0, 100);
  if (me.whatsappAutoAdd && canOpen(me.role, "/clients")) return { me, client: await tx.client.create({ data: { companyId: me.companyId, agentId: me.id, name: label.length > 1 ? label : phone, phone, kind: "BUYER", notes: "Added by itself: wrote on WhatsApp" } }) };
  await tx.unknownSender.upsert({ where: { userId_phone: { userId, phone } }, create: { userId, phone, name: label }, update: { at: new Date(), ...(label ? { name: label } : {}) } });
  return { me, client: null };
}
const chatOf = (tx: Tx, me: Me, clientId: string) => tx.chat.upsert({ where: { userId_clientId: { userId: me.id, clientId } }, create: { companyId: me.companyId, userId: me.id, clientId }, update: {}, include: everything });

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
export type OldChat = { phone: string; name: string; messages: { waId: string; fromMe: boolean; body: string; at: Date }[] };
/** One chat from before the phone was linked. Nobody answers these messages; a stranger's are not kept. */
export async function saveHistory(userId: string, old: OldChat) {
  const phone = cleanPhone(old.phone), messages = [...old.messages].sort((a, b) => a.at.getTime() - b.at.getTime()).slice(-HISTORY.messages), last = messages.at(-1);
  if (!phone || !last) return false;
  return inCompany(userId, async (tx) => {
    const me = await tx.user.findUniqueOrThrow({ where: { id: userId } }), label = old.name.trim().slice(0, 100);
    if (!me.whatsappLive || phone === me.whatsappNumber) return false;
    const known = await tx.client.findUnique({ where: { companyId_phone: { companyId: me.companyId, phone } } }), wrote = messages.some((m) => !m.fromMe);
    if (!known && !(me.whatsappAutoAdd && canOpen(me.role, "/clients"))) {
      if (wrote) await tx.unknownSender.upsert({ where: { userId_phone: { userId, phone } }, create: { userId, phone, name: label, at: last.at }, update: label ? { name: label } : {} });
      return false;
    }
    const client = known ?? await tx.client.create({ data: { companyId: me.companyId, agentId: me.id, name: label.length > 1 ? label : phone, phone, kind: "BUYER", notes: "Added by itself: an old WhatsApp chat" } });
    const chat = await chatOf(tx, me, client.id);
    await tx.message.createMany({ data: messages.map((m) => ({ chatId: chat.id, waId: m.waId, author: m.fromMe ? "PERSON" as const : "CLIENT" as const, body: m.body, at: m.at, delivery: m.fromMe ? "SENT" as const : null })), skipDuplicates: true });
    const newest = await tx.message.findFirst({ where: { chatId: chat.id }, orderBy: { at: "desc" } });
    // Old chats may be private ones, so the AI does not answer there by itself until the user wants it.
    await tx.chat.update({ where: { id: chat.id }, data: { lastMessageAt: newest!.at, ...(wrote ? { clientWrote: true } : {}), ...(known ? {} : { aiMode: me.aiMode === "OFF" ? "OFF" as const : "SUGGEST" as const }) } });
    return true;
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
