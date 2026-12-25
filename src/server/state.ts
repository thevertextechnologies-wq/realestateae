/** What one person may see, in the shapes of src/lib/types.ts. */
import { canOpen } from "@/lib/config";
import type { Assistant, Chat, Database, DealDocument, FollowUp, Message, PipelineStep, User as PublicUser } from "@/lib/types";
import type { Chat as ChatRow, Message as MessageRow, User } from "@/generated/prisma/client";
import { aiReady } from "./ai";
import { loadPresent } from "./attendance";
import { db } from "./db";
import { refuse } from "./errors";
import { dateOnly, isManager } from "./people";
import { loadWorkspace } from "./workspace";
import { serverOnline } from "./whatsapp/link";


const publicUser = (u: User): PublicUser => ({
  id: u.id, name: u.name, email: u.email, phone: u.phone, role: u.role, jobTitle: u.jobTitle, brn: u.brn, brnExpiry: dateOnly(u.brnExpiry) ?? "", active: u.active,
  whatsapp: { status: u.whatsappNumber ? "CONNECTED" : "DISCONNECTED", number: u.whatsappNumber ?? "", connectedAt: u.whatsappConnectedAt?.getTime() ?? null, live: u.whatsappLive }, aiMode: u.aiMode, aiCalls: u.aiCalls, aiLive: u.aiLive, aiRingSeconds: u.aiRingSeconds,
});
const toChat = (c: ChatRow, last?: MessageRow & { voice: object | null }): Chat => ({ id: c.id, userId: c.userId, clientId: c.clientId, aiMode: c.aiMode, handover: c.handover, draft: c.draft, unread: c.unread, clientWrote: c.clientWrote, memory: c.memory as Chat["memory"], last: last ? toMessage(last) : null });
const sound = { voice: { select: { messageId: true } } } as const;
const toMessage = (m: MessageRow & { voice: object | null }): Message => ({ voice: !!m.voice, delivery: m.delivery, id: m.id, author: m.author, body: m.body, at: m.at.getTime() });

/**
 * Chats, calls, voice messages and the AI log belong to the person whose number it is. Nobody else reads them,
 * not even the owner or a manager. Only when someone has left does the owner see theirs.
 */
export const ownTalks = (me: User) => (me.role === "OWNER" ? { companyId: me.companyId, OR: [{ userId: me.id }, { user: { active: false } }] } : { companyId: me.companyId, userId: me.id });
/** The inbox shows only the chats of the number that is linked now. Those of another number are kept, but hidden until it is linked again. */
const openChats = (me: User) => {
  const mine = { companyId: me.companyId, userId: me.id, number: me.whatsappNumber ?? "none" };
  return me.role === "OWNER" ? { OR: [mine, { companyId: me.companyId, user: { active: false } }] } : mine;
};

export async function loadState(me: User): Promise<Database> {
  const { companyId } = me;
  const may = (path: string) => canOpen(me.role, path);
  const mine = me.role === "AGENT" ? { companyId, agentId: me.id } : { companyId };
  const own = ownTalks(me);
  const reports = may("/reports");
  const newest = { createdAt: "desc" } as const;
  const [link, online, senders, company, users, clients, leads, listings, viewings, deals, tasks, chats, calls, activity, sent, missed, pipelines, followUps, workspace, attendance] = await Promise.all([
    db.whatsAppLink.findUnique({ where: { userId: me.id } }),
    serverOnline(),
    db.unknownSender.findMany({ where: { userId: me.id, hidden: false, number: me.whatsappNumber ?? "none" }, orderBy: { at: "desc" }, take: 50 }),
    db.company.findUniqueOrThrow({ where: { id: companyId } }),
    db.user.findMany({ where: { companyId }, orderBy: { createdAt: "asc" } }),
    db.client.findMany({ where: mine, orderBy: newest }),
    db.lead.findMany({ where: mine, orderBy: newest }),
    db.listing.findMany({ where: { companyId }, orderBy: newest }),
    may("/viewings") ? db.viewing.findMany({ where: mine, orderBy: { startsAt: "asc" } }) : [],
    may("/deals") ? db.deal.findMany({ where: mine, orderBy: newest, include: { instalments: { orderBy: { dueOn: "asc" } } } }) : [],
    db.task.findMany({ where: { companyId }, orderBy: newest }),
    db.chat.findMany({ where: openChats(me), orderBy: { lastMessageAt: "desc" }, include: { messages: { orderBy: { at: "desc" }, take: 1, include: sound }, client: true } }),
    db.call.findMany({ where: own, orderBy: { at: "desc" }, take: 500, include: { client: true } }),
    isManager(me) ? db.activity.findMany({ where: { companyId }, orderBy: { at: "desc" }, take: 30 }) : [],
    reports ? db.message.groupBy({ by: ["author"], where: { chat: { companyId } }, _count: true }) : [],
    reports ? db.call.groupBy({ by: ["userId"], where: { companyId, outcome: "MISSED", direction: "IN", state: "DONE" }, _count: true }) : [],
    may("/follow-ups") ? db.pipeline.findMany({ where: { companyId, OR: [{ userId: null }, { userId: me.id }] }, orderBy: { createdAt: "asc" } }) : [],
    may("/follow-ups") ? db.followUp.findMany({ where: me.role === "AGENT" ? { companyId, userId: me.id } : { companyId }, orderBy: { createdAt: "desc" }, take: 500, include: { pipeline: true } }) : [],
    loadWorkspace(me),
    loadPresent(me),
  ]);
  // Chats and calls stay readable after a client moved to a colleague.
  const talking = [...chats, ...calls].map((x) => x.client).filter((c) => !clients.some((k) => k.id === c.id));
  const known = [...clients, ...new Map(talking.map((c) => [c.id, c])).values()];
  const talksWith = new Set([...chats, ...calls].map((x) => x.clientId));
  return {
    ...workspace,
    ...attendance,
    currentUserId: me.id,
    company: { workStart: company.workStart, name: company.name, orn: company.orn, trn: company.trn, phone: company.phone, address: company.address, permitWarningDays: company.permitWarningDays, defaultCommission: company.defaultCommission, defaultAgentShare: company.defaultAgentShare },
    assistant: { ...(company.assistant as Assistant), instructions: (company.assistant as Partial<Assistant>).instructions ?? "" },
    myInstructions: me.aiInstructions,
    pipelines: pipelines.map((p) => ({ id: p.id, shared: !p.userId, name: p.name, trigger: p.trigger, prompt: p.prompt, steps: p.steps as PipelineStep[], hoursFrom: p.hoursFrom, hoursTo: p.hoursTo, active: p.active })),
    // Where each lead stands. What was written stays in the chat.
    followUps: followUps.map((f) => ({ id: f.id, pipelineId: f.pipelineId, pipeline: f.pipeline.name, steps: (f.pipeline.steps as PipelineStep[]).length, leadId: f.leadId, clientId: f.clientId, userId: f.userId, step: f.step, status: f.status, reason: f.reason, nextAt: f.nextAt.getTime(), busy: !!f.busyUntil && f.busyUntil.getTime() > Date.now(), log: f.log as FollowUp["log"], createdAt: f.createdAt.getTime() })),
    link: { status: link?.status ?? "OFF", qr: link?.status === "SCAN" ? link.qr : null, problem: link?.problem ?? "", serverOnline: online, autoAdd: me.whatsappAutoAdd },
    senders: senders.map((x) => ({ id: x.id, phone: x.phone, name: x.name, at: x.at.getTime() })),
    aiReady: aiReady(),
    voiceReady: !!process.env.ELEVENLABS_API_KEY,
    users: users.map(publicUser),
    clients: known.map((c) => {
      // The accountant needs names on deals, not the clients' private details.
      const hide = !may("/clients") && !talksWith.has(c.id);
      return { id: c.id, name: c.name, phone: hide ? "" : c.phone, email: hide ? "" : c.email, kind: c.kind, nationality: hide ? "" : c.nationality, language: c.language, agentId: c.agentId, notes: hide ? "" : c.notes, optIn: c.optIn, noFollowUps: c.noFollowUps, createdAt: c.createdAt.getTime() };
    }),
    leads: leads.map((l) => ({ id: l.id, clientId: l.clientId, agentId: l.agentId, stage: l.stage, source: l.source, purpose: l.purpose, area: l.area, propertyType: l.propertyType, beds: l.beds, budget: l.budget, listingId: l.listingId, followUpOn: dateOnly(l.followUpOn), notes: may("/leads") ? l.notes : "", createdAt: l.createdAt.getTime(), firstReplyMinutes: l.firstReplyMinutes })),
    listings: listings.map((l) => ({ id: l.id, ref: l.ref, title: l.title, purpose: l.purpose, propertyType: l.propertyType, area: l.area, building: l.building, beds: l.beds, baths: l.baths, sizeSqft: l.sizeSqft, price: l.price, offPlan: l.offPlan, handover: dateOnly(l.handover) ?? "", permitNumber: l.permitNumber, permitExpiry: dateOnly(l.permitExpiry) ?? "", portals: l.portals, status: l.status, agentId: l.agentId, ownerId: l.ownerId, description: l.description, createdAt: l.createdAt.getTime() })),
    viewings: viewings.map((v) => ({ id: v.id, leadId: v.leadId, listingId: v.listingId, agentId: v.agentId, startsAt: v.startsAt.getTime(), status: v.status, feedback: v.feedback })),
    deals: deals.map((d) => ({ id: d.id, ref: d.ref, leadId: d.leadId, listingId: d.listingId, agentId: d.agentId, purpose: d.purpose, price: d.price, commissionPercent: d.commissionPercent, agentSharePercent: d.agentSharePercent, stage: d.stage, documents: d.documents as DealDocument[], commissionReceived: d.commissionReceived, closedOn: dateOnly(d.closedOn), createdAt: d.createdAt.getTime(), instalments: d.instalments.map((i) => ({ id: i.id, label: i.label, percent: i.percent, dueOn: dateOnly(i.dueOn)!, paid: i.paid })) })),
    tasks: tasks.map((t) => ({ id: t.id, title: t.title, details: t.details, status: t.status, priority: t.priority, dueOn: dateOnly(t.dueOn), assigneeId: t.assigneeId, createdAt: t.createdAt.getTime() })),
    chats: chats.map((c) => toChat(c, c.messages[0])),
    calls: calls.map((c) => ({ id: c.id, clientId: c.clientId, userId: c.userId, direction: c.direction, channel: c.channel, handledBy: c.byAi ? "AI" as const : "PERSON" as const, outcome: c.outcome, state: c.state, seconds: c.seconds, at: c.at.getTime(), summary: c.summary, transcript: c.transcript as Database["calls"][number]["transcript"] })),
    activity: activity.map((a) => ({ id: a.id, userId: a.userId, text: a.text, at: a.at.getTime() })),
    stats: { sentByAi: sent.find((s) => s.author === "AI")?._count ?? 0, sentByPeople: sent.find((s) => s.author === "PERSON")?._count ?? 0, missedCalls: Object.fromEntries(missed.map((m) => [m.userId, m._count])) },
  };
}

export async function loadMessages(me: User, chatId: string): Promise<{ chat: Chat; messages: Message[] }> {
  const chat = await db.chat.findFirst({ where: { id: chatId, ...openChats(me) } });
  if (!chat) return refuse("This chat was not found", 404);
  const rows = await db.message.findMany({ where: { chatId }, orderBy: { at: "desc" }, take: 200, include: sound });
  return { chat: toChat(chat, rows[0]), messages: rows.reverse().map(toMessage) };
}
export async function loadVoice(me: User, messageId: string) {
  const note = await db.voiceNote.findFirst({ where: { messageId, message: { chat: openChats(me) } } });
  return note ?? refuse("This voice message was not found", 404);
}
