/** What happens after a client wrote, sent a voice message or called. The WhatsApp server will call these too. */
import type { Delivery, Prisma, User } from "@/generated/prisma/client";
import { QUIET_MINUTES, REPLIED } from "@/lib/config";
import { isoDay } from "@/lib/format";
import type { Assistant, Call } from "@/lib/types";
import { runAgent, type AgentChat } from "./agent";
import { redact, wasDown } from "./ai";
import { startRun } from "./ai-log";
import { db, type Tx } from "./db";
import { clientAnswered, personWrote } from "./follow-up-rules";
import { listen, speak, voiceReady } from "./voice";

/** The text of a voice message until it is written down. */
export const VOICE = "Voice message";
export type Sound = { mime: string; data: Uint8Array<ArrayBuffer> };
export const modeOf = (chat: AgentChat) => chat.aiMode ?? chat.user.aiMode;
/** The AI may send by itself; otherwise it only writes a draft. */
export function sendsAlone(chat: AgentChat) {
  const a = chat.company.assistant as Assistant;
  const now = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Dubai", hour: "2-digit", minute: "2-digit" }).format(Date.now());
  const working = a.hoursFrom <= a.hoursTo ? now >= a.hoursFrom && now < a.hoursTo : now >= a.hoursFrom || now < a.hoursTo;
  return modeOf(chat) === "AUTO" && !(a.when === "AFTER_HOURS" && working);
}
export const everything = { client: true, user: true, company: true } as const;
export const lock = (tx: Tx, companyId: string) => tx.$queryRaw`SELECT "id" FROM "Company" WHERE "id" = ${companyId} FOR UPDATE`;

/** On a linked phone a message still has to be sent; in test mode it is done. */
export const toSend = (user: User): Delivery | null => (user.whatsappLive ? "PENDING" : null);
type FromPhone = { waId?: string; at?: Date };

/** Saves what a client sent. The answer comes later, from answerClient. */
export async function receive(tx: Tx, chatId: string, body: string, sound?: Sound, { waId, at = new Date() }: FromPhone = {}) {
  const message = await tx.message.create({ data: { chatId, author: "CLIENT", body, at, waId, ...(sound ? { voice: { create: sound } } : {}) } });
  await tx.chat.update({ where: { id: chatId }, data: { clientWrote: true, lastMessageAt: at, draft: null, unread: { increment: 1 } } });
  await clientAnswered(tx, (await tx.chat.findUniqueOrThrow({ where: { id: chatId } })).clientId, body);
  return message.id;
}

/** Saves what a person wrote, in the CRM or on their phone. */
export async function personReplied(tx: Tx, chat: AgentChat, body: string, { waId, at = new Date(), delivery = toSend(chat.user), sound }: FromPhone & { delivery?: Delivery | null; sound?: Sound } = {}) {
  const message = await tx.message.create({ data: { chatId: chat.id, author: "PERSON", body, at, waId, delivery, ...(sound ? { voice: { create: sound } } : {}) } });
  // The AI must not talk over a person: it stays quiet here for some minutes.
  await tx.chat.update({ where: { id: chat.id }, data: { draft: null, unread: 0, lastMessageAt: at, handover: modeOf(chat) === "AUTO" ? REPLIED : null } });
  await personWrote(tx, chat.userId, chat.clientId);
  for (const lead of await tx.lead.findMany({ where: { clientId: chat.clientId, agentId: chat.userId, stage: "NEW" } })) await tx.lead.update({ where: { id: lead.id }, data: { stage: "CONTACTED", firstReplyMinutes: Math.max(1, Math.round((Date.now() - lead.createdAt.getTime()) / 60_000)) } });
  return message.id;
}

/** What was said last. On a real phone, what was only played in test mode does not count. */
export const historyOf = async (chat: AgentChat) => (await db.message.findMany({ where: { chatId: chat.id, author: { not: "SYSTEM" }, ...(chat.user.whatsappLive ? { OR: [{ waId: { not: null } }, { delivery: { not: null } }] } : {}) }, orderBy: { at: "desc" }, take: 14 })).reverse();

/** A person is writing here right now. */
const personIsHere = (chatId: string) => db.message.findFirst({ where: { chatId, author: "PERSON", at: { gt: new Date(Date.now() - QUIET_MINUTES * 60_000) } }, select: { id: true } });
/**
 * What clients wrote and nobody answered. When the server starts: everything it missed. Later: chats a person left alone,
 * and answers that failed, up to three times an hour.
 */
export async function unanswered(userId: string, since: Date, starting = true) {
  const from = new Date(Math.max(since.getTime(), Date.now() - 2 * 3_600_000));
  const me = await db.user.findUnique({ where: { id: userId }, select: { whatsappNumber: true } });
  if (!me?.whatsappNumber) return [];
  const chats = await db.chat.findMany({ where: { userId, number: me.whatsappNumber, draft: null, clientWrote: true, lastMessageAt: { gte: from } }, include: { ...everything, messages: { where: { author: { not: "SYSTEM" } }, orderBy: { at: "desc" }, take: 1 } } });
  const found: { chatId: string; messageId: string }[] = [];
  for (const c of chats) {
    const last = c.messages[0];
    if (last?.author !== "CLIENT" || last.at < from || modeOf(c) === "OFF") continue;
    const failed = async () => { const runs = await db.aiRun.findMany({ where: { chatId: c.id, status: "FAILED", at: { gt: new Date(Date.now() - 3_600_000) } }, select: { at: true } }); return runs.length < 3 && runs.every((r) => r.at.getTime() < Date.now() - 2 * 60_000); };
    if (c.handover === REPLIED ? !(await personIsHere(c.id)) : starting ? !c.handover || wasDown(c.handover) : wasDown(c.handover) && (await failed())) found.push({ chatId: c.id, messageId: last.id });
  }
  return found;
}

/** Runs after the message is saved, so nobody waits for it. */
export async function answerClient(chatId: string, messageId: string) {
  const start = await db.chat.findUnique({ where: { id: chatId }, include: everything });
  const heard = await db.voiceNote.findUnique({ where: { messageId } });
  if (!start) return;
  // What the AI asked a person for stays in the chat and the tasks. The talk itself goes on.
  if (start.handover && !(start.handover === REPLIED && (await personIsHere(chatId)))) { await db.chat.updateMany({ where: { id: chatId, handover: start.handover }, data: { handover: null } }); start.handover = null; }
  const on = !start.handover && modeOf(start) !== "OFF";
  // A voice message is written down even when the AI does not answer, so the agent can read it.
  if (!on && !(heard && start.user.aiCalls && voiceReady())) return;
  const first = await db.message.findUnique({ where: { id: messageId } });
  if (!first) return;
  const clean = (text: string) => redact(text, [start.client.name]);
  const run = await startRun(start, heard ? "VOICE" : "TEXT", clean(first.body));
  try {
    let words: string | null = first.body;
    // Also the voice messages just before this one, which were not answered on their own.
    const unheard = await db.message.findMany({ where: { chatId, author: "CLIENT", body: VOICE, voice: { isNot: null }, at: { gt: new Date(Date.now() - 86_400_000) } }, orderBy: { at: "desc" }, take: 5, include: { voice: true } });
    if (heard) words = first.body === VOICE ? null : first.body;
    for (const m of voiceReady() ? unheard : []) {
      const text = await listen(m.voice!.data, m.voice!.mime, run, start.client.language);
      if (!text) continue;
      await db.message.update({ where: { id: m.id }, data: { body: text } });
      if (m.id === messageId) { words = text; await run.setQuestion(clean(text)); }
    }
    if (!on) return await run.end("SKIPPED", { reason: "The AI is off or paused in this chat. It only wrote down the voice message." });

    const history = await historyOf(start);
    const answer = words ? await runAgent(start, history, run, { voice: !!heard, alone: sendsAlone(start) }) : { reply: "", handover: "a voice message could not be understood", failed: true };
    const spoken = heard && answer.reply && start.user.aiCalls && sendsAlone(start) ? await speak(answer.reply, (start.company.assistant as Assistant).voice, run) : null;

    const result = await db.$transaction(async (tx) => {
      await lock(tx, start.companyId);
      const chat = await tx.chat.findUniqueOrThrow({ where: { id: chatId }, include: { ...everything, messages: { where: { author: { not: "SYSTEM" } }, orderBy: { at: "desc" }, take: 1 } } });
      // Someone replied, wrote again, disconnected, linked another number or switched the AI off while it was thinking.
      if (chat.handover || modeOf(chat) === "OFF" || chat.number !== chat.user.whatsappNumber || chat.messages[0]?.id !== messageId) return "SKIPPED" as const;
      const alone = sendsAlone(chat), at = new Date();
      if (answer.reply && alone) {
        await tx.message.create({ data: { chatId, author: "AI", body: answer.reply, at, delivery: toSend(chat.user), ...(spoken ? { voice: { create: spoken } } : {}) } });
        if (spoken) await followUpCall(tx, chat, words!, answer.reply);
      }
      if (answer.handover) await tx.message.create({ data: { chatId, author: "SYSTEM", body: `AI needs you: ${answer.handover}`, at: new Date(at.getTime() + 1) } });
      if (answer.handover && !answer.failed && alone) await askPerson(tx, chat, clean(answer.handover));
      await tx.chat.update({ where: { id: chatId }, data: { lastMessageAt: at, handover: answer.handover, draft: answer.reply && !alone ? answer.reply : null } });
      return answer.failed ? "FAILED" as const : answer.handover ? "HANDED_OVER" as const : alone ? "ANSWERED" as const : "DRAFTED" as const;
    }, { timeout: 20_000, maxWait: 10_000 });
    await run.end(result, { reply: clean(answer.reply), reason: result === "SKIPPED" ? "Someone replied or wrote again first, so this answer was not used" : (answer.handover ?? "") });
  } catch (e) {
    console.error("[answer]", e);
    await run.end("FAILED", { reason: "Something went wrong on the server" });
    // The client must not be forgotten because of an error.
    await db.chat.updateMany({ where: { id: chatId, handover: null }, data: { handover: "the AI stopped working" } });
  }
}

/** A task for the agent. The whole team sees tasks, so the client's name stays out. */
async function askPerson(tx: Tx, chat: AgentChat, what: string) {
  const title = `Answer client ...${chat.client.phone.slice(-4)} on WhatsApp: ${what}`.slice(0, 150);
  if (await tx.task.findFirst({ where: { companyId: chat.companyId, title, status: { not: "DONE" } } })) return;
  await tx.task.create({ data: { companyId: chat.companyId, assigneeId: chat.userId, title, details: "The AI could not settle this in the chat.", priority: "HIGH", dueOn: new Date(`${isoDay(Date.now())}T00:00:00Z`) } });
}
/** A client who talks to the AI after a missed call: the conversation is kept with that call. */
async function followUpCall(tx: Tx, chat: AgentChat, question: string, reply: string) {
  const call = await tx.call.findFirst({ where: { userId: chat.userId, clientId: chat.clientId, outcome: "MISSED", state: "DONE", direction: "IN", channel: "WHATSAPP", at: { gt: new Date(Date.now() - 86_400_000) } }, orderBy: { at: "desc" } });
  if (!call) return;
  const transcript = [...(call.transcript as Call["transcript"]), { who: "CLIENT", text: question }, { who: "AI", text: reply }].slice(-60);
  await tx.call.update({ where: { id: call.id }, data: { byAi: true, summary: "The AI followed up with voice messages", transcript: transcript as Prisma.InputJsonValue } });
}

/** Saves a missed call. When the user wants it, the AI asks the client to send a voice message. */
export async function missedCall(tx: Tx, chat: AgentChat, fresh = true): Promise<string | null> {
  const at = new Date(), { user, company } = chat, agent = user.name.split(" ")[0];
  await tx.call.create({ data: { companyId: chat.companyId, clientId: chat.clientId, userId: chat.userId, direction: "IN", channel: "WHATSAPP", outcome: "MISSED", at } });
  await tx.message.create({ data: { chatId: chat.id, author: "SYSTEM", body: "Missed WhatsApp call", at } });
  await tx.chat.update({ where: { id: chat.id }, data: { lastMessageAt: at, clientWrote: true, unread: { increment: 1 } } });
  await clientAnswered(tx, chat.clientId);
  if (!user.aiCalls || !fresh) return null;
  const next = sendsAlone(chat) ? "Send a voice message here, or write, and we will help you now." : `Please send a voice message here, or write, and ${agent} will get back to you.`;
  const body = `Hello, this is ${company.name}. Sorry, ${agent} missed your call. ${next}`;
  return (await tx.message.create({ data: { chatId: chat.id, author: "AI", body, at: new Date(at.getTime() + 1), delivery: user.whatsappLive ? (voiceReady() ? "HELD" : "PENDING") : null } })).id;
}
/** Adds the sound to a message the AI already wrote. */
export async function speakMessage(messageId: string) {
  if (!voiceReady()) return;
  const message = await db.message.findUnique({ where: { id: messageId }, include: { chat: { include: everything } } });
  if (!message) return;
  const run = await startRun(message.chat, "VOICE", "Missed WhatsApp call");
  const sound = await speak(message.body, (message.chat.company.assistant as Assistant).voice, run);
  if (sound) await db.voiceNote.create({ data: { messageId, ...sound } });
  await db.message.updateMany({ where: { id: messageId, delivery: "HELD" }, data: { delivery: "PENDING" } });
  await run.end("ANSWERED", { reply: message.body, reason: sound ? "" : "Sent as text only: the voice did not work" });
}
