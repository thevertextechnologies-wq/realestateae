/** What happens after a client wrote, sent a voice message or called. The WhatsApp server will call these too. */
import type { Prisma } from "@/generated/prisma/client";
import type { Assistant, Call } from "@/lib/types";
import { runAgent, type AgentChat } from "./agent";
import { redact } from "./ai";
import { startRun } from "./ai-log";
import { db, type Tx } from "./db";
import { listen, speak, voiceReady } from "./voice";

export type Sound = { mime: string; data: Uint8Array<ArrayBuffer> };
const modeOf = (chat: AgentChat) => chat.aiMode ?? chat.user.aiMode;
/** The AI may send by itself; otherwise it only writes a draft. */
function sendsAlone(chat: AgentChat) {
  const a = chat.company.assistant as Assistant;
  const now = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Dubai", hour: "2-digit", minute: "2-digit" }).format(Date.now());
  const working = a.hoursFrom <= a.hoursTo ? now >= a.hoursFrom && now < a.hoursTo : now >= a.hoursFrom || now < a.hoursTo;
  return modeOf(chat) === "AUTO" && !(a.when === "AFTER_HOURS" && working);
}
const everything = { client: true, user: true, company: true } as const;
const lock = (tx: Tx, companyId: string) => tx.$queryRaw`SELECT "id" FROM "Company" WHERE "id" = ${companyId} FOR UPDATE`;

/** Saves what a client sent. The answer comes later, from answerClient. */
export async function receive(tx: Tx, chatId: string, body: string, sound?: Sound) {
  const at = new Date();
  const message = await tx.message.create({ data: { chatId, author: "CLIENT", body, at, ...(sound ? { voice: { create: sound } } : {}) } });
  await tx.chat.update({ where: { id: chatId }, data: { clientWrote: true, lastMessageAt: at, draft: null, unread: { increment: 1 } } });
  return message.id;
}

/** Runs after the message is saved, so nobody waits for it. */
export async function answerClient(chatId: string, messageId: string) {
  const start = await db.chat.findUnique({ where: { id: chatId }, include: everything });
  const heard = await db.voiceNote.findUnique({ where: { messageId } });
  if (!start) return;
  const on = !start.handover && modeOf(start) !== "OFF";
  // A voice message is written down even when the AI does not answer, so the agent can read it.
  if (!on && !(heard && start.user.aiCalls && voiceReady())) return;
  const first = await db.message.findUnique({ where: { id: messageId } });
  if (!first) return;
  const clean = (text: string) => redact(text, [start.client.name]);
  const run = await startRun(start, heard ? "VOICE" : "TEXT", clean(first.body));
  try {
    let words: string | null = first.body;
    if (heard) {
      words = voiceReady() ? await listen(heard.data, heard.mime, run, start.client.language) : null;
      if (words) { await db.message.update({ where: { id: messageId }, data: { body: words } }); await run.setQuestion(clean(words)); }
    }
    if (!on) return await run.end("SKIPPED", { reason: "The AI is off or paused in this chat. It only wrote down the voice message." });

    const history = (await db.message.findMany({ where: { chatId, author: { not: "SYSTEM" } }, orderBy: { at: "desc" }, take: 14 })).reverse();
    const answer = words ? await runAgent(start, history, run, { voice: !!heard, alone: sendsAlone(start) }) : { reply: "", handover: "a voice message could not be understood", failed: true };
    const spoken = heard && answer.reply && start.user.aiCalls && sendsAlone(start) ? await speak(answer.reply, (start.company.assistant as Assistant).voice, run) : null;

    const result = await db.$transaction(async (tx) => {
      await lock(tx, start.companyId);
      const chat = await tx.chat.findUniqueOrThrow({ where: { id: chatId }, include: { ...everything, messages: { where: { author: { not: "SYSTEM" } }, orderBy: { at: "desc" }, take: 1 } } });
      // Someone replied, wrote again, disconnected or switched the AI off while it was thinking.
      if (chat.handover || modeOf(chat) === "OFF" || !chat.user.whatsappNumber || chat.messages[0]?.id !== messageId) return "SKIPPED" as const;
      const alone = sendsAlone(chat), at = new Date();
      if (answer.reply && alone) {
        await tx.message.create({ data: { chatId, author: "AI", body: answer.reply, at, ...(spoken ? { voice: { create: spoken } } : {}) } });
        if (spoken) await followUpCall(tx, chat, words!, answer.reply);
      }
      if (answer.handover) await tx.message.create({ data: { chatId, author: "SYSTEM", body: `AI stepped back: ${answer.handover}`, at: new Date(at.getTime() + 1) } });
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

/** A client who talks to the AI after a missed call: the conversation is kept with that call. */
async function followUpCall(tx: Tx, chat: AgentChat, question: string, reply: string) {
  const call = await tx.call.findFirst({ where: { userId: chat.userId, clientId: chat.clientId, outcome: "MISSED", channel: "WHATSAPP", at: { gt: new Date(Date.now() - 86_400_000) } }, orderBy: { at: "desc" } });
  if (!call) return;
  const transcript = [...(call.transcript as Call["transcript"]), { who: "CLIENT", text: question }, { who: "AI", text: reply }].slice(-60);
  await tx.call.update({ where: { id: call.id }, data: { byAi: true, summary: "The AI followed up with voice messages", transcript: transcript as Prisma.InputJsonValue } });
}

/** Saves a missed call. When the user wants it, the AI asks the client to send a voice message. */
export async function missedCall(tx: Tx, chat: AgentChat): Promise<string | null> {
  const at = new Date(), { user, company } = chat, agent = user.name.split(" ")[0], assistant = company.assistant as Assistant;
  await tx.call.create({ data: { companyId: chat.companyId, clientId: chat.clientId, userId: chat.userId, direction: "IN", channel: "WHATSAPP", outcome: "MISSED", at } });
  await tx.message.create({ data: { chatId: chat.id, author: "SYSTEM", body: "Missed WhatsApp call", at } });
  await tx.chat.update({ where: { id: chat.id }, data: { lastMessageAt: at, clientWrote: true, unread: { increment: 1 } } });
  if (!user.aiCalls) return null;
  const next = sendsAlone(chat) && !chat.handover ? "Send me a voice message here, or write, and I will help you now." : `Please send a voice message here, or write, and ${agent} will get back to you.`;
  const body = `Hello, this is ${assistant.name}, the AI assistant at ${company.name}. Sorry, ${agent} missed your call. ${next}`;
  return (await tx.message.create({ data: { chatId: chat.id, author: "AI", body, at: new Date(at.getTime() + 1) } })).id;
}
/** Adds the sound to a message the AI already wrote. */
export async function speakMessage(messageId: string) {
  if (!voiceReady()) return;
  const message = await db.message.findUnique({ where: { id: messageId }, include: { chat: { include: everything } } });
  if (!message) return;
  const run = await startRun(message.chat, "VOICE", "Missed WhatsApp call");
  const sound = await speak(message.body, (message.chat.company.assistant as Assistant).voice, run);
  if (sound) await db.voiceNote.create({ data: { messageId, ...sound } });
  await run.end("ANSWERED", { reply: message.body, reason: sound ? "" : "Sent as text only: the voice did not work" });
}
