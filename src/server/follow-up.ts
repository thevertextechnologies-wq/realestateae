/** Runs the follow-up pipelines. The WhatsApp server calls this; "Do it now" on a lead does too. */
import type { Prisma } from "@/generated/prisma/client";
import { canOpen } from "@/lib/config";
import { addDays, fromDubai, isoDay } from "@/lib/format";
import { DAILY_LIMIT, insideHours } from "@/lib/pipeline";
import type { Assistant, FollowUp } from "@/lib/types";
import { writeFollowUp, type AgentChat } from "./agent";
import { redact } from "./ai";
import { CALL_HOURS, OPEN, orderCall, whyNoCall } from "./ai-calls";
import { startRun } from "./ai-log";
import { everything, historyOf, lock, modeOf, toSend } from "./answer";
import { db, type Tx } from "./db";
import { nextTime, stepsOf } from "./follow-up-rules";
import { speak, voiceReady } from "./voice";

const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
/** Time between two follow-ups from the same number. */
const GAP = 3 * MINUTE;
const MAX_TRIES = 5;
const all = { pipeline: true, client: true, user: true, company: true, lead: { include: { viewings: { where: { status: "PLANNED" }, orderBy: { startsAt: "desc" }, take: 1 } } } } as const;
type Row = Prisma.FollowUpGetPayload<{ include: typeof all }>;

/** Null when it cannot start: every client is in one pipeline at a time, and in each one only once. */
export async function startFollowUp(tx: Tx, pipeline: Prisma.PipelineGetPayload<object>, lead: { id: string; clientId: string; agentId: string; companyId: string }, again = false) {
  if (await tx.followUp.findFirst({ where: { clientId: lead.clientId, status: "ACTIVE" } })) return null;
  const key = { pipelineId: pipeline.id, leadId: lead.id }, old = await tx.followUp.findUnique({ where: { pipelineId_leadId: key } });
  if (old && !again) return null;
  const fresh = { userId: lead.agentId, step: 0, status: "ACTIVE" as const, reason: "", tries: 0, busyUntil: null, nextAt: nextTime(pipeline, 0) };
  return old ? tx.followUp.update({ where: { id: old.id }, data: fresh }) : tx.followUp.create({ data: { ...key, ...fresh, companyId: lead.companyId, clientId: lead.clientId } });
}

/** Finds the leads for which a pipeline of this person has to start. */
export async function enrol(userId: string) {
  const me = await db.user.findUnique({ where: { id: userId } });
  if (!me?.active || !me.whatsappNumber || me.aiMode === "OFF" || !canOpen(me.role, "/leads")) return 0;
  const mine = await db.pipeline.findMany({ where: { companyId: me.companyId, active: true, trigger: { not: "MANUAL" }, OR: [{ userId: null }, { userId }] }, orderBy: { createdAt: "asc" } });
  let started = 0;
  for (const p of mine) {
    const since = p.activeSince ?? p.createdAt, yesterday = new Date(Date.now() - DAY);
    const from = { userId, number: me.whatsappNumber }, wrote = { some: { ...from, clientWrote: true } };
    const when: Prisma.LeadWhereInput = p.trigger === "NEW_LEAD" ? { createdAt: { gte: since }, stage: { in: ["NEW", "CONTACTED"] }, client: { optIn: true, chats: { none: { ...from, clientWrote: true } } } }
      : p.trigger === "AFTER_VIEWING" ? { viewings: { some: { status: "DONE", startsAt: { gte: new Date(since.getTime() - DAY), lte: new Date() } } }, client: { OR: [{ optIn: true }, { chats: wrote }] } }
      : { client: { chats: { some: { ...from, lastMessageAt: { gte: since, lte: yesterday } } }, OR: [{ optIn: true }, { chats: wrote }] } };
    const leads = await db.lead.findMany({ where: { AND: [when, { companyId: me.companyId, agentId: userId, stage: { notIn: ["WON", "LOST"] }, followUps: { none: { pipelineId: p.id } }, client: { noFollowUps: false, followUps: { none: { status: "ACTIVE" } } } }] }, orderBy: { createdAt: "asc" }, take: 20 });
    for (const lead of leads) {
      if (p.trigger === "NO_REPLY") {
        const last = await db.message.findFirst({ where: { author: { not: "SYSTEM" }, chat: { ...from, clientId: lead.clientId } }, orderBy: { at: "desc" } });
        // A client who waits for us needs a person, not a reminder.
        if (!last || last.author === "CLIENT" || last.at > yesterday) continue;
      }
      if (await db.$transaction(async (tx) => { await lock(tx, me.companyId); return startFollowUp(tx, p, lead); })) started++;
    }
  }
  return started;
}

/** The follow-up of this person that is due longest. */
export const dueFollowUp = (userId: string) => db.followUp.findFirst({ where: { userId, status: "ACTIVE", nextAt: { lte: new Date() }, OR: [{ busyUntil: null }, { busyUntil: { lt: new Date() } }] }, orderBy: { nextAt: "asc" }, select: { id: true } });

const end = (id: string, reason: string) => db.followUp.updateMany({ where: { id, status: "ACTIVE" }, data: { status: "STOPPED", reason, busyUntil: null } });
const later = (id: string, at: number, reason: string, more = {}) => db.followUp.updateMany({ where: { id, status: "ACTIVE" }, data: { nextAt: new Date(at), reason, busyUntil: null, ...more } });

/** Does the next step of one follow-up. By hand, it does not wait for its time. */
export async function runFollowUp(id: string, byHand = false) {
  const free = { OR: [{ busyUntil: null }, { busyUntil: { lt: new Date() } }] };
  const { count } = await db.followUp.updateMany({ where: { id, status: "ACTIVE", ...free, ...(byHand ? {} : { nextAt: { lte: new Date() } }) }, data: { busyUntil: new Date(Date.now() + 5 * MINUTE) } });
  if (!count) return;
  try { await work(await db.followUp.findUniqueOrThrow({ where: { id }, include: all }), byHand); }
  catch (e) {
    console.error("[follow-up]", e instanceof Error ? e.name : "error");
    await later(id, Date.now() + HOUR, "Something went wrong. It tries again.", { tries: { increment: 1 } });
  }
}

async function work(f: Row, byHand: boolean) {
  const { pipeline, lead, client, user } = f, step = stepsOf(pipeline)[f.step], now = Date.now();
  if (!pipeline.active) return end(f.id, "The pipeline was turned off");
  if (!user.active || lead.agentId !== user.id) return end(f.id, "The lead has another agent now");
  if (lead.stage === "WON" || lead.stage === "LOST") return end(f.id, `The lead is ${lead.stage.toLowerCase()}`);
  if (client.noFollowUps) return end(f.id, "The client does not want follow-ups");
  if (f.tries >= MAX_TRIES) return end(f.id, "It did not work five times. See the AI log");
  if (!step) return void (await db.followUp.updateMany({ where: { id: f.id, status: "ACTIVE" }, data: { status: "DONE", reason: "All steps are done", busyUntil: null } }));
  const open = insideHours(now, pipeline);
  if (!byHand && open > now) return later(f.id, open, "");

  const makeTask = (title: string, did: string) => db.$transaction(async (tx) => {
    await lock(tx, f.companyId);
    if (!(await still(tx, f))) return;
    // The whole team sees tasks, so the client's name stays out.
    await tx.task.create({ data: { companyId: f.companyId, assigneeId: user.id, title: title.slice(0, 120) + ` (client ...${client.phone.slice(-4)})`, details: `From the pipeline "${pipeline.name}". Open the lead to see more.`, priority: "HIGH", dueOn: new Date(`${isoDay(now)}T00:00:00Z`) } });
    await advance(tx, f, did);
  });
  if (step.kind === "TASK") return void (await makeTask(step.text, "Task made"));

  if (!user.whatsappNumber) return later(f.id, now + HOUR, "Waiting: WhatsApp is not linked");
  const viewing = lead.viewings[0]?.startsAt.getTime() ?? 0;
  if (!byHand && viewing > now) return later(f.id, insideHours(viewing + DAY, pipeline), "Waiting: a viewing is planned");
  if (!byHand) {
    const day = new Date(fromDubai(isoDay(now), "00:00"));
    const [today, last] = await Promise.all([db.followUp.count({ where: { userId: user.id, sentAt: { gte: day } } }), db.followUp.findFirst({ where: { userId: user.id, sentAt: { not: null } }, orderBy: { sentAt: "desc" } })]);
    if (today >= DAILY_LIMIT) return later(f.id, fromDubai(addDays(isoDay(now), 1), pipeline.hoursFrom), "Waiting: today's limit is reached");
    if (last && last.sentAt!.getTime() > now - GAP) return later(f.id, last.sentAt!.getTime() + GAP, "");
  }
  const key = { userId: user.id, clientId: client.id, number: user.whatsappNumber };
  const chat: AgentChat = await db.chat.upsert({ where: { userId_clientId_number: key }, create: { ...key, companyId: f.companyId }, update: {}, include: everything });
  if (!client.optIn && !chat.clientWrote) return end(f.id, "The client has not agreed to WhatsApp messages");
  if (modeOf(chat) === "OFF") return later(f.id, now + HOUR, "Waiting: the AI is off for this chat");
  if (chat.draft) return later(f.id, now + HOUR, "Waiting: a draft in this chat is not sent yet");
  if (await db.call.findFirst({ where: { userId: user.id, clientId: client.id, ...OPEN } })) return later(f.id, now + 2 * MINUTE, "Waiting: the AI is calling this client");
  if (step.kind === "CALL") {
    const legal = insideHours(now, CALL_HOURS);
    if (!byHand && legal > now) return later(f.id, legal, "Waiting: calls are only allowed from 9:00 to 18:00");
    const no = modeOf(chat) !== "AUTO" ? "The AI does not act by itself in this chat" : await db.$transaction(async (tx) => {
      await lock(tx, f.companyId);
      if (!(await still(tx, f))) return "";
      const reason = await whyNoCall(tx, chat);
      if (reason) return reason;
      await orderCall(tx, chat, [step.text, pipeline.prompt].filter(Boolean).join("\n"));
      await advance(tx, f, "The AI calls", new Date());
      return "";
    });
    // A person calls when the AI cannot.
    if (no) await makeTask("Call this client", `Task made instead of an AI call: ${no}`);
    return;
  }

  // ---------- Write it ----------
  const clean = (text: string) => redact(text, [client.name]);
  const run = await startRun(chat, step.kind === "VOICE" ? "VOICE" : "TEXT", clean(`Follow-up "${pipeline.name}", step ${f.step + 1}: ${step.text}`));
  const fill = (text: string) => text.replaceAll("{name}", client.name.split(" ")[0]).replaceAll("{agent}", user.name.split(" ")[0]).replaceAll("{company}", f.company.name);
  const answer = step.exact ? { reply: fill(step.text), handover: null, failed: false } : await writeFollowUp(chat, lead, await historyOf(chat), { goal: pipeline.prompt, task: step.text, voice: step.kind === "VOICE", number: f.step + 1, last: f.step + 1 === stepsOf(pipeline).length }, run);
  if (answer.failed) {
    await run.end("FAILED", { reason: answer.handover ?? "" });
    return later(f.id, now + 2 * HOUR, `Trying again later: ${answer.handover}`, { tries: { increment: 1 } });
  }
  if (!answer.reply) {
    await run.end("HANDED_OVER", { reason: answer.handover ?? "" });
    return end(f.id, `The AI did not send it: ${answer.handover}`);
  }
  const alone = modeOf(chat) === "AUTO";
  const sound = step.kind === "VOICE" && alone && voiceReady() ? await speak(answer.reply, (f.company.assistant as Assistant).voice, run) : null;

  const result = await db.$transaction(async (tx) => {
    await lock(tx, f.companyId);
    // The client may have answered while the AI was writing.
    const fresh = await tx.chat.findUniqueOrThrow({ where: { id: chat.id }, include: everything });
    if (!(await still(tx, f)) || fresh.client.noFollowUps || fresh.number !== fresh.user.whatsappNumber || modeOf(fresh) !== modeOf(chat)) return "SKIPPED" as const;
    const at = new Date();
    if (!alone) {
      await tx.chat.update({ where: { id: chat.id }, data: { draft: answer.reply, lastMessageAt: at } });
      await advance(tx, f, "Draft written, you send it");
      return "DRAFTED" as const;
    }
    await tx.message.create({ data: { chatId: chat.id, author: "AI", body: answer.reply, at, delivery: toSend(fresh.user), ...(sound ? { voice: { create: sound } } : {}) } });
    // The AI leads this chat again, so it also answers the reply.
    await tx.chat.update({ where: { id: chat.id }, data: { lastMessageAt: at, handover: null } });
    if (lead.stage === "NEW") await tx.lead.update({ where: { id: lead.id }, data: { stage: "CONTACTED", firstReplyMinutes: lead.firstReplyMinutes ?? Math.max(1, Math.round((Date.now() - lead.createdAt.getTime()) / MINUTE)) } });
    await advance(tx, f, sound ? "Voice message sent" : "Message sent", at);
    return "ANSWERED" as const;
  }, { timeout: 20_000, maxWait: 10_000 });
  if (result === "SKIPPED") await db.followUp.updateMany({ where: { id: f.id }, data: { busyUntil: null } });
  await run.end(result, { reply: clean(answer.reply), reason: result === "SKIPPED" ? "Something changed while it was written, so it was not used" : step.kind === "VOICE" && alone && !sound ? "Sent as text only: the voice did not work" : "" });
}

/** Whether nobody stopped or moved it meanwhile. */
const still = (tx: Tx, f: Row) => tx.followUp.findFirst({ where: { id: f.id, status: "ACTIVE", step: f.step, pipeline: { active: true } } });
async function advance(tx: Tx, f: Row, did: string, sentAt?: Date) {
  const step = f.step + 1, done = step >= stepsOf(f.pipeline).length;
  const log = [...(f.log as FollowUp["log"]), { at: Date.now(), step, did }].slice(-30);
  await tx.followUp.update({ where: { id: f.id }, data: { step, log, tries: 0, busyUntil: null, ...(sentAt ? { sentAt } : {}), ...(done ? { status: "DONE", reason: "All steps are done" } : { reason: "", nextAt: nextTime(f.pipeline, step) }) } });
}
