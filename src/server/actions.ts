/** Every change. Each one checks its input, the role and whose record it is, inside one transaction. */
import { z } from "zod";
import { Prisma, type Client, type Company, type User } from "@/generated/prisma/client";
import { canOpen, dealDocuments, portalSources, roleLabels, stageLabels } from "@/lib/config";
import { fromDubai, isoDay, time } from "@/lib/format";
import { permitState } from "@/lib/permit";
import { cleanPhone } from "@/lib/phone";
import type { Assistant, DealDocument } from "@/lib/types";
import { answerClient, missedCall, personReplied, receive, speakMessage } from "./answer";
import { runFollowUp, startFollowUp } from "./follow-up";
import { hashPassword, notPersonal, passwordSchema } from "./auth";
import { db, type Tx } from "./db";
import { refuse } from "./errors";
import { dateOnly, isManager, toDate } from "./state";
import { turnOff } from "./whatsapp/link";

type Context = { tx: Tx; me: User; company: Company; log: (text: string) => Promise<unknown>; /** Runs once the change is saved. */ later: (work: () => Promise<unknown>) => void };
const action = <S extends z.ZodType>(input: S, run: (v: z.output<S>, ctx: Context) => Promise<unknown>) => ({ input, run: run as (v: unknown, ctx: Context) => Promise<unknown> });

// ---------- Input ----------
const id = z.string().min(1).max(40);
const text = (max: number) => z.string().trim().max(max, `Use at most ${max} characters`).default("");
const required = (label: string, max: number, min = 1) => z.string().trim().min(min, `Enter ${label}`).max(max);
const day = z.string().refine((v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().startsWith(v), "Enter a valid date");
const optionalDay = z.union([z.literal(""), z.null(), day]).default(null).transform((v) => v || null);
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Enter a valid time");
const whole = (label: string, min = 0, max = 2_000_000_000) => z.number({ error: `Enter ${label}` }).int(`Enter ${label} as a whole number`).min(min, `Enter ${label}`).max(max, `${label} is too high`);
const share = z.number({ error: "Enter a percentage" }).min(0).max(100, "A percentage cannot be above 100");
const phone = z.string().transform((v, ctx) => {
  const clean = cleanPhone(v);
  if (!clean) { ctx.addIssue({ code: "custom", message: "Enter the phone number with its country code, for example +971 50 123 4567" }); return z.NEVER; }
  return clean;
});
const email = z.string().trim().toLowerCase().max(150).pipe(z.email("Enter a valid email address"));
const optionalEmail = z.union([z.literal(""), email]).default("");
const role = z.enum(["OWNER", "MANAGER", "AGENT", "COORDINATOR", "ACCOUNTANT"]);
const purpose = z.enum(["SALE", "RENT"]);
const source = z.enum(["PROPERTY_FINDER", "BAYUT", "DUBIZZLE", "WHATSAPP", "WEBSITE", "REFERRAL", "WALK_IN"]);
const stage = z.enum(["NEW", "CONTACTED", "VIEWING", "OFFER", "WON", "LOST"]);
const aiMode = z.enum(["OFF", "SUGGEST", "AUTO"]);

// ---------- Rules ----------
const found = <T>(row: T | null): T => row ?? refuse("This record no longer exists", 404);
const allow = (me: User, path: string) => { if (!canOpen(me.role, path)) refuse("Your role does not allow this", 403); };
/** Agents only change their own records. */
function allowRecord(me: User, path: string, agentId: string) {
  allow(me, path);
  if (me.role === "AGENT" && agentId !== me.id) refuse("This belongs to another agent", 403);
}
const manager = (me: User) => { if (!isManager(me)) refuse("Only the owner or a manager can do this", 403); };
const owner = (me: User) => { if (me.role !== "OWNER") refuse("Only the owner can do this", 403); };
/** On a linked phone, a test would send the AI's answer to the real client. */
export const testOnly = (me: User) => { if (!me.whatsappNumber) refuse("Turn on test mode in Settings first"); if (me.whatsappLive) refuse("Tests are only for test mode: your real phone is linked"); };
const minutesSince = (d: Date) => Math.max(1, Math.round((Date.now() - d.getTime()) / 60_000));
const today = () => isoDay(Date.now());
const colleague = async ({ tx, me }: Context, userId: string) => found(await tx.user.findFirst({ where: { id: userId, companyId: me.companyId } }));
const activeColleague = async (ctx: Context, userId: string) => { const u = await colleague(ctx, userId); return u.active ? u : refuse(`${u.name} is no longer active`); };
const one = {
  client: async ({ tx, me }: Context, x: string) => found(await tx.client.findFirst({ where: { id: x, companyId: me.companyId } })),
  lead: async ({ tx, me }: Context, x: string) => found(await tx.lead.findFirst({ where: { id: x, companyId: me.companyId }, include: { client: true } })),
  listing: async ({ tx, me }: Context, x: string) => found(await tx.listing.findFirst({ where: { id: x, companyId: me.companyId } })),
  viewing: async ({ tx, me }: Context, x: string) => found(await tx.viewing.findFirst({ where: { id: x, companyId: me.companyId } })),
  deal: async ({ tx, me }: Context, x: string) => found(await tx.deal.findFirst({ where: { id: x, companyId: me.companyId }, include: { instalments: true } })),
  task: async ({ tx, me }: Context, x: string) => found(await tx.task.findFirst({ where: { id: x, companyId: me.companyId } })),
  /** People write only from their own number. */
  ownChat: async ({ tx, me }: Context, x: string) => {
    const chat = found(await tx.chat.findFirst({ where: { id: x, companyId: me.companyId }, include: { client: true } }));
    return chat.userId === me.id ? chat : refuse("You can read this chat, but only its owner can reply from this number", 403);
  },
};

const clientInput = z.object({ name: required("the name", 100, 2), phone, email: optionalEmail, kind: z.enum(["BUYER", "TENANT", "OWNER", "INVESTOR"]), nationality: text(60), language: text(30), agentId: id, notes: text(2000), optIn: z.boolean(), noFollowUps: z.boolean().optional() });
async function saveClient(v: z.output<typeof clientInput>, ctx: Context, old?: Client) {
  const { tx, me } = ctx;
  if (old) allowRecord(me, "/clients", old.agentId);
  allowRecord(me, "/clients", v.agentId);
  if (old?.agentId !== v.agentId) await activeColleague(ctx, v.agentId);
  const twin = await tx.client.findFirst({ where: { companyId: me.companyId, phone: v.phone, NOT: { id: old?.id ?? "" } }, include: { agent: true } });
  if (twin) refuse(`This number is already in the CRM (agent: ${twin.agent.name})`, 409);
  const row = old ? await tx.client.update({ where: { id: old.id }, data: v }) : await tx.client.create({ data: { ...v, companyId: me.companyId } });
  await ctx.log(`${old ? "updated" : "added"} ${v.name}`);
  return row;
}

const assistantInput = z.object({
  name: required("a name", 40), instructions: text(4000), greeting: required("a greeting", 400), languages: z.array(z.string().max(30)).min(1, "Choose at least one language").max(20), hoursFrom: clock, hoursTo: clock, when: z.enum(["ALWAYS", "AFTER_HOURS"]), handoverWords: text(500),
  mayBookViewings: z.boolean(), maySendListings: z.boolean(), voice: text(40), knowledge: z.array(z.object({ id: z.string().max(40), question: required("the question", 200), answer: required("the answer", 1000) })).max(50, "Use at most 50 facts"),
}) satisfies z.ZodType<Assistant>;

const pipelineInput = z.object({
  id: id.optional(), shared: z.boolean(), name: required("a name", 60), trigger: z.enum(["NEW_LEAD", "NO_REPLY", "AFTER_VIEWING", "MANUAL"]), prompt: text(4000), hoursFrom: clock, hoursTo: clock,
  steps: z.array(z.object({ id: z.string().max(40), kind: z.enum(["MESSAGE", "VOICE", "TASK"]), wait: whole("the waiting time", 0, 365), unit: z.enum(["MINUTES", "HOURS", "DAYS"]), exact: z.boolean(), text: required("what the step should do", 1000, 3) })).min(1, "Add at least one step").max(10, "Use at most 10 steps"),
}).refine((v) => v.hoursFrom < v.hoursTo, "The sending hours must end after they start");
/** Team pipelines belong to the managers, the others to the person who made them. */
async function myPipeline({ tx, me }: Context, x: string) {
  const p = found(await tx.pipeline.findFirst({ where: { id: x, companyId: me.companyId, OR: [{ userId: null }, { userId: me.id }] } }));
  if (!p.userId && !isManager(me)) refuse("Only the owner or a manager can change a team pipeline", 403);
  return p;
}
const chatId = z.object({ chatId: id });
export const actions = {
  // ---------- Clients and leads ----------
  addClient: action(clientInput, async (v, ctx) => (await saveClient(v, ctx)).id),
  updateClient: action(clientInput.extend({ id }), async ({ id: clientId, ...v }, ctx) => (await saveClient(v, ctx, await one.client(ctx, clientId))).id),
  saveLead: action(z.object({
    id: id.optional(), clientId: id.optional(), newClient: z.object({ name: required("the client's name", 100, 2), phone, optIn: z.boolean() }).optional(), agentId: id, source, purpose, area: required("the area", 80), propertyType: required("the property type", 40),
    beds: whole("the bedrooms", 0, 20), budget: whole("the budget"), listingId: id.nullable(), followUpOn: optionalDay, notes: text(2000),
  }), async ({ id: leadId, newClient, clientId, ...v }, ctx) => {
    const { tx, me } = ctx;
    const old = leadId ? await one.lead(ctx, leadId) : null;
    if (old) allowRecord(me, "/leads", old.agentId);
    allowRecord(me, "/leads", v.agentId);
    if (old?.agentId !== v.agentId) await activeColleague(ctx, v.agentId);
    if (v.listingId) await one.listing(ctx, v.listingId);
    const data = { ...v, followUpOn: toDate(v.followUpOn) };
    if (old) { await tx.lead.update({ where: { id: old.id }, data }); await ctx.log(`updated the lead of ${old.client.name}`); return old.id; }
    const client = newClient ? await saveClient({ ...newClient, email: "", kind: v.purpose === "RENT" ? "TENANT" : "BUYER", nationality: "", language: "English", agentId: v.agentId, notes: "" }, ctx) : await one.client(ctx, clientId ?? "");
    allowRecord(me, "/leads", client.agentId);
    const lead = await tx.lead.create({ data: { ...data, clientId: client.id, companyId: me.companyId } });
    await ctx.log(`added a lead for ${client.name}`);
    return lead.id;
  }),
  moveLead: action(z.object({ id, stage }), async (v, ctx) => {
    const lead = await one.lead(ctx, v.id);
    allowRecord(ctx.me, "/leads", lead.agentId);
    if (lead.stage === v.stage) return;
    await ctx.tx.lead.update({ where: { id: lead.id }, data: { stage: v.stage, firstReplyMinutes: lead.firstReplyMinutes ?? (v.stage === "NEW" ? null : minutesSince(lead.createdAt)) } });
    await ctx.log(`moved ${lead.client.name} to ${stageLabels[v.stage]}`);
  }),

  // ---------- Follow-ups ----------
  savePipeline: action(pipelineInput, async ({ id: pipelineId, shared, ...v }, ctx) => {
    allow(ctx.me, "/follow-ups");
    if (shared) manager(ctx.me);
    const data = { ...v, userId: shared ? null : ctx.me.id };
    const row = pipelineId ? await ctx.tx.pipeline.update({ where: { id: (await myPipeline(ctx, pipelineId)).id }, data }) : await ctx.tx.pipeline.create({ data: { ...data, companyId: ctx.me.companyId } });
    // Nobody else's number may go on with what is now one person's pipeline.
    if (!shared) await ctx.tx.followUp.updateMany({ where: { pipelineId: row.id, status: "ACTIVE", userId: { not: ctx.me.id } }, data: { status: "STOPPED", reason: "The pipeline is no longer for the team" } });
    if (shared) await ctx.log(`${pipelineId ? "changed" : "added"} the pipeline ${v.name}`);
    return row.id;
  }),
  setPipelineActive: action(z.object({ id, active: z.boolean() }), async (v, ctx) => {
    allow(ctx.me, "/follow-ups");
    const p = await myPipeline(ctx, v.id);
    if (p.active === v.active) return;
    await ctx.tx.pipeline.update({ where: { id: p.id }, data: { active: v.active, ...(v.active ? { activeSince: new Date() } : {}) } });
    if (!v.active) await ctx.tx.followUp.updateMany({ where: { pipelineId: p.id, status: "ACTIVE" }, data: { status: "STOPPED", reason: "The pipeline was turned off" } });
    if (!p.userId) await ctx.log(`turned the pipeline ${p.name} ${v.active ? "on" : "off"}`);
  }),
  deletePipeline: action(z.object({ id }), async (v, ctx) => { allow(ctx.me, "/follow-ups"); await ctx.tx.pipeline.delete({ where: { id: (await myPipeline(ctx, v.id)).id } }); }),
  startFollowUp: action(z.object({ leadId: id, pipelineId: id }), async (v, ctx) => {
    const { tx, me } = ctx;
    allow(me, "/follow-ups");
    const lead = await one.lead(ctx, v.leadId);
    if (lead.agentId !== me.id) refuse("Only the agent of this lead can start it: the messages go out from their number", 403);
    if (lead.stage === "WON" || lead.stage === "LOST") refuse("This lead is closed");
    const p = found(await tx.pipeline.findFirst({ where: { id: v.pipelineId, companyId: me.companyId, OR: [{ userId: null }, { userId: me.id }] } }));
    if (!p.active) refuse("Turn this pipeline on first");
    if (lead.client.noFollowUps) refuse("This client does not want follow-ups");
    if (!lead.client.optIn && !(await tx.chat.findFirst({ where: { userId: me.id, clientId: lead.clientId, clientWrote: true } }))) refuse("This client has not agreed to WhatsApp messages");
    if (!(await startFollowUp(tx, p, lead, true))) refuse("This client is in a pipeline already", 409);
  }),
  stopFollowUp: action(z.object({ id }), async (v, ctx) => {
    const f = found(await ctx.tx.followUp.findFirst({ where: { id: v.id, companyId: ctx.me.companyId } }));
    allowRecord(ctx.me, "/follow-ups", f.userId);
    await ctx.tx.followUp.updateMany({ where: { id: f.id, status: "ACTIVE" }, data: { status: "STOPPED", reason: `Stopped by ${ctx.me.name}` } });
  }),
  /** Does the next step without waiting for its time. */
  runFollowUp: action(z.object({ id }), async (v, ctx) => {
    allow(ctx.me, "/follow-ups");
    const f = found(await ctx.tx.followUp.findFirst({ where: { id: v.id, userId: ctx.me.id } }));
    if (f.status !== "ACTIVE") refuse("This follow-up is over");
    ctx.later(() => runFollowUp(f.id, true));
  }),

  // ---------- Listings ----------
  saveListing: action(z.object({
    id: id.optional(), title: required("a title", 120, 5), purpose, propertyType: required("the property type", 40), area: required("the area", 80), building: required("the building", 100), beds: whole("the bedrooms", 0, 20), baths: whole("the bathrooms", 0, 20), sizeSqft: whole("the size", 1, 1_000_000), price: whole("the price", 1),
    offPlan: z.boolean(), handover: optionalDay, permitNumber: text(40), permitExpiry: optionalDay, agentId: id, ownerId: id.nullable(), description: text(4000),
  }), async ({ id: listingId, ...v }, ctx) => {
    const { tx, me } = ctx;
    allow(me, "/listings");
    const old = listingId ? await one.listing(ctx, listingId) : null;
    if (old) allowRecord(me, "/listings", old.agentId);
    allowRecord(me, "/listings", v.agentId);
    if (old?.agentId !== v.agentId) await activeColleague(ctx, v.agentId);
    if (v.ownerId && v.ownerId !== old?.ownerId) allowRecord(me, "/clients", (await one.client(ctx, v.ownerId)).agentId);
    const data = { ...v, handover: toDate(v.handover), permitExpiry: toDate(v.permitExpiry) };
    if (old) {
      // An advert must never stay online without a valid permit.
      const state = permitState({ permitNumber: v.permitNumber, permitExpiry: v.permitExpiry }, today(), 0);
      const offline = old.status === "PUBLISHED" && (state === "MISSING" || state === "EXPIRED");
      await tx.listing.update({ where: { id: old.id }, data: { ...data, ...(offline ? { status: "DRAFT", portals: [] } : {}) } });
      await ctx.log(`updated ${old.ref}`);
      return old.id;
    }
    const { listingCounter } = await tx.company.update({ where: { id: me.companyId }, data: { listingCounter: { increment: 1 } } });
    const listing = await tx.listing.create({ data: { ...data, companyId: me.companyId, ref: `VE-${listingCounter}` } });
    await ctx.log(`added ${listing.ref}`);
    return listing.id;
  }),
  publishListing: action(z.object({ id, portals: z.array(source.refine((s) => portalSources.includes(s))).min(1, "Choose at least one portal") }), async (v, ctx) => {
    const listing = await one.listing(ctx, v.id);
    allowRecord(ctx.me, "/listings", listing.agentId);
    if (listing.status === "CLOSED") refuse("This property is already sold or rented");
    const state = permitState({ permitNumber: listing.permitNumber, permitExpiry: dateOnly(listing.permitExpiry) }, today(), 0);
    if (state === "MISSING") refuse("Add the Trakheesi permit number and its expiry date first");
    if (state === "EXPIRED") refuse("The Trakheesi permit has expired. Renew it before publishing");
    await ctx.tx.listing.update({ where: { id: listing.id }, data: { status: "PUBLISHED", portals: [...new Set(v.portals)] } });
    await ctx.log(`published ${listing.ref}`);
  }),
  setListingStatus: action(z.object({ id, status: z.enum(["DRAFT", "RESERVED"]) }), async (v, ctx) => {
    const listing = await one.listing(ctx, v.id);
    allowRecord(ctx.me, "/listings", listing.agentId);
    if (listing.status === "CLOSED") refuse("This property is already sold or rented");
    await ctx.tx.listing.update({ where: { id: listing.id }, data: { status: v.status, ...(v.status === "DRAFT" ? { portals: [] } : {}) } });
    await ctx.log(`changed ${listing.ref} to ${v.status === "DRAFT" ? "draft" : "reserved"}`);
  }),

  // ---------- Viewings ----------
  addViewing: action(z.object({ leadId: id, listingId: id, date: day, clock }), async (v, ctx) => {
    const { tx, me } = ctx;
    const lead = await one.lead(ctx, v.leadId), listing = await one.listing(ctx, v.listingId);
    allowRecord(me, "/viewings", lead.agentId);
    const startsAt = new Date(fromDubai(v.date, v.clock));
    if (startsAt.getTime() <= Date.now()) refuse("Choose a time in the future");
    if (listing.status === "CLOSED") refuse("This property is already sold or rented");
    const gap = 45 * 60_000;
    const clash = await tx.viewing.findFirst({ where: { agentId: lead.agentId, status: "PLANNED", startsAt: { gt: new Date(startsAt.getTime() - gap), lt: new Date(startsAt.getTime() + gap) } } });
    if (clash) refuse(`The agent already has a viewing at ${time(clash.startsAt.getTime())}`, 409);
    const viewing = await tx.viewing.create({ data: { companyId: me.companyId, leadId: lead.id, listingId: listing.id, agentId: lead.agentId, startsAt } });
    if (lead.stage === "NEW" || lead.stage === "CONTACTED") await tx.lead.update({ where: { id: lead.id }, data: { stage: "VIEWING", firstReplyMinutes: lead.firstReplyMinutes ?? minutesSince(lead.createdAt) } });
    await ctx.log(`booked a viewing for ${lead.client.name}`);
    return viewing.id;
  }),
  closeViewing: action(z.object({ id, status: z.enum(["DONE", "CANCELLED", "NO_SHOW"]), feedback: text(1000) }), async (v, ctx) => {
    const viewing = await one.viewing(ctx, v.id);
    allowRecord(ctx.me, "/viewings", viewing.agentId);
    await ctx.tx.viewing.update({ where: { id: viewing.id }, data: { status: v.status, feedback: v.feedback } });
  }),

  // ---------- Deals ----------
  addDeal: action(z.object({ leadId: id, listingId: id, price: whole("the price", 1), commissionPercent: share, agentSharePercent: share }), async (v, ctx) => {
    const { tx, me } = ctx;
    const lead = await one.lead(ctx, v.leadId), listing = await one.listing(ctx, v.listingId);
    allow(me, "/leads");
    allowRecord(me, "/deals", lead.agentId);
    if (listing.purpose !== lead.purpose) refuse("The lead and the listing must both be for sale, or both for rent");
    if (listing.status === "CLOSED") refuse("This property is already sold or rented");
    if (await tx.deal.findFirst({ where: { leadId: lead.id, stage: { not: "COMPLETED" } } })) refuse("This lead already has an open deal", 409);
    const names = dealDocuments[listing.purpose === "RENT" ? "RENT" : listing.offPlan ? "OFF_PLAN" : "SALE"];
    const { dealCounter } = await tx.company.update({ where: { id: me.companyId }, data: { dealCounter: { increment: 1 } } });
    const deal = await tx.deal.create({ data: { ...v, companyId: me.companyId, agentId: lead.agentId, purpose: listing.purpose, ref: `D-${dealCounter}`, documents: names.map((name) => ({ name, done: false })) } });
    await tx.lead.update({ where: { id: lead.id }, data: { stage: "OFFER", firstReplyMinutes: lead.firstReplyMinutes ?? minutesSince(lead.createdAt) } });
    await ctx.log(`opened deal ${deal.ref}`);
    return deal.id;
  }),
  moveDeal: action(z.object({ id, stage: z.enum(["OFFER", "FORM_F", "NOC", "TRANSFER", "COMPLETED"]) }), async (v, ctx) => {
    const { tx } = ctx;
    const deal = await one.deal(ctx, v.id);
    allowRecord(ctx.me, "/deals", deal.agentId);
    if (deal.stage === "COMPLETED") refuse("This deal is completed");
    const done = v.stage === "COMPLETED";
    if (done) {
      const missing = (deal.documents as DealDocument[]).filter((d) => !d.done).length;
      if (missing) refuse(`${missing} document${missing === 1 ? " is" : "s are"} still missing`);
      if ((await one.listing(ctx, deal.listingId)).status === "CLOSED") refuse("This property was already sold or rented in another deal", 409);
      await tx.lead.update({ where: { id: deal.leadId }, data: { stage: "WON" } });
      await tx.listing.update({ where: { id: deal.listingId }, data: { status: "CLOSED", portals: [] } });
    }
    await tx.deal.update({ where: { id: deal.id }, data: { stage: v.stage, closedOn: done ? toDate(today()) : null } });
    await ctx.log(`${done ? "completed" : "moved"} deal ${deal.ref}`);
  }),
  setDocument: action(z.object({ id, name: z.string().max(80), done: z.boolean() }), async (v, ctx) => {
    const deal = await one.deal(ctx, v.id);
    allowRecord(ctx.me, "/deals", deal.agentId);
    if (deal.stage === "COMPLETED") refuse("This deal is completed");
    await ctx.tx.deal.update({ where: { id: deal.id }, data: { documents: (deal.documents as DealDocument[]).map((d) => (d.name === v.name ? { ...d, done: v.done } : d)) } });
  }),
  addInstalment: action(z.object({ id, label: required("what it is for", 80), percent: share.gt(0, "Enter a share above 0%"), dueOn: day }), async ({ id: dealId, dueOn, ...v }, ctx) => {
    const deal = await one.deal(ctx, dealId);
    allowRecord(ctx.me, "/deals", deal.agentId);
    const total = deal.instalments.reduce((n, i) => n + i.percent, v.percent);
    if (total > 100.001) refuse(`The plan would be ${Math.round(total * 100) / 100}%. It cannot be more than 100%`);
    await ctx.tx.instalment.create({ data: { ...v, dealId: deal.id, dueOn: toDate(dueOn)! } });
  }),
  setInstalmentPaid: action(z.object({ id, instalmentId: id, paid: z.boolean() }), async (v, ctx) => {
    const deal = await one.deal(ctx, v.id);
    allowRecord(ctx.me, "/deals", deal.agentId);
    await ctx.tx.instalment.updateMany({ where: { id: v.instalmentId, dealId: deal.id }, data: { paid: v.paid } });
  }),
  setCommissionReceived: action(z.object({ id, received: z.boolean() }), async (v, ctx) => {
    if (!isManager(ctx.me) && ctx.me.role !== "ACCOUNTANT") refuse("Only the owner, a manager or the accountant can do this", 403);
    const deal = await one.deal(ctx, v.id);
    await ctx.tx.deal.update({ where: { id: deal.id }, data: { commissionReceived: v.received } });
    await ctx.log(`marked the commission of ${deal.ref} as ${v.received ? "received" : "not received"}`);
  }),

  // ---------- Tasks ----------
  saveTask: action(z.object({ id: id.optional(), title: required("the task", 150), details: text(2000), status: z.enum(["TODO", "DOING", "DONE"]), priority: z.enum(["LOW", "MEDIUM", "HIGH"]), dueOn: optionalDay, assigneeId: id }), async ({ id: taskId, ...v }, ctx) => {
    const old = taskId ? await one.task(ctx, taskId) : null;
    if (old?.assigneeId !== v.assigneeId) await activeColleague(ctx, v.assigneeId);
    const data = { ...v, dueOn: toDate(v.dueOn) };
    await (old ? ctx.tx.task.update({ where: { id: old.id }, data }) : ctx.tx.task.create({ data: { ...data, companyId: ctx.me.companyId } }));
  }),
  moveTask: action(z.object({ id, status: z.enum(["TODO", "DOING", "DONE"]) }), async (v, ctx) => { await ctx.tx.task.update({ where: { id: (await one.task(ctx, v.id)).id }, data: { status: v.status } }); }),
  deleteTask: action(z.object({ id }), async (v, ctx) => { const t = await one.task(ctx, v.id); await ctx.tx.task.delete({ where: { id: t.id } }); await ctx.log(`deleted the task "${t.title}"`); }),

  // ---------- Team ----------
  saveUser: action(z.object({ id: id.optional(), name: required("the name", 100, 2), email, phone, role, jobTitle: text(80), brn: text(20), brnExpiry: optionalDay, password: passwordSchema.optional() }), async ({ id: userId, password, ...v }, ctx) => {
    const { tx, me } = ctx;
    manager(me);
    const old = userId ? await colleague(ctx, userId) : null;
    const senior = (r?: string) => r === "OWNER" || r === "MANAGER";
    if (me.role !== "OWNER" && old?.id !== me.id && (senior(v.role) || senior(old?.role))) refuse("Only the owner can add or change managers", 403);
    // This also keeps at least one owner: only an owner can change owners, and never themselves.
    if (old?.id === me.id && old.role !== v.role) refuse("You cannot change your own role");
    if (await tx.user.findFirst({ where: { email: v.email, NOT: { id: old?.id ?? "" } } })) refuse("Someone already uses this email", 409);
    const data = { ...v, brnExpiry: toDate(v.brnExpiry) };
    if (old) { await tx.user.update({ where: { id: old.id }, data }); await ctx.log(`updated ${v.name}`); return; }
    if (!password) return refuse("Choose a first password");
    notPersonal(password, v.name, v.email);
    await tx.user.create({ data: { ...data, companyId: me.companyId, passwordHash: await hashPassword(password) } });
    await ctx.log(`added ${v.name} as ${roleLabels[v.role]}`);
  }),
  resetPassword: action(z.object({ id, password: passwordSchema }), async (v, ctx) => {
    manager(ctx.me);
    const user = await colleague(ctx, v.id);
    if (user.id === ctx.me.id) refuse("Change your own password under Settings");
    notPersonal(v.password, user.name, user.email);
    if (ctx.me.role !== "OWNER" && isManager(user)) refuse("Only the owner can do this", 403);
    await ctx.tx.user.update({ where: { id: user.id }, data: { passwordHash: await hashPassword(v.password), mustChangePassword: true } });
    await ctx.tx.session.deleteMany({ where: { userId: user.id } });
    await ctx.log(`set a new password for ${user.name}`);
  }),
  /** Someone leaves: their open work moves to a colleague and their chats stay on record. */
  deactivateUser: action(z.object({ id, handTo: id }), async (v, ctx) => {
    const { tx, me } = ctx;
    manager(me);
    const user = await colleague(ctx, v.id), heir = await activeColleague(ctx, v.handTo);
    if (user.id === me.id) refuse("You cannot deactivate yourself");
    if (me.role !== "OWNER" && isManager(user)) refuse("Only the owner can do this", 403);
    if (heir.id === user.id) refuse("Choose another colleague");
    const mine = { companyId: me.companyId, agentId: user.id }, move = { agentId: heir.id };
    await tx.client.updateMany({ where: mine, data: move });
    await tx.lead.updateMany({ where: mine, data: move });
    await tx.listing.updateMany({ where: mine, data: move });
    await tx.deal.updateMany({ where: { ...mine, stage: { not: "COMPLETED" } }, data: move });
    await tx.viewing.updateMany({ where: { ...mine, status: "PLANNED" }, data: move });
    await tx.task.updateMany({ where: { assigneeId: user.id, status: { not: "DONE" } }, data: { assigneeId: heir.id } });
    await tx.user.update({ where: { id: user.id }, data: { active: false, aiMode: "OFF", aiCalls: false } });
    await tx.followUp.updateMany({ where: { userId: user.id, status: "ACTIVE" }, data: { status: "STOPPED", reason: "The agent left" } });
    await turnOff(tx, user.id);
    await tx.session.deleteMany({ where: { userId: user.id } });
    await ctx.log(`deactivated ${user.name} and moved the work to ${heir.name}`);
  }),
  reactivateUser: action(z.object({ id }), async (v, ctx) => {
    manager(ctx.me);
    const user = await colleague(ctx, v.id);
    if (ctx.me.role !== "OWNER" && isManager(user)) refuse("Only the owner can do this", 403);
    await ctx.tx.user.update({ where: { id: user.id }, data: { active: true } });
    await ctx.log(`reactivated ${user.name}`);
  }),

  // ---------- My WhatsApp and AI ----------
  /** Test mode: chats work, nothing reaches a real phone. */
  connectWhatsApp: action(z.object({ number: phone }), async (v, ctx) => {
    if (ctx.me.whatsappLive) refuse("Your phone is linked already");
    if (await ctx.tx.user.findFirst({ where: { whatsappNumber: v.number, NOT: { id: ctx.me.id } } })) refuse("This number is already connected to another person", 409);
    await ctx.tx.user.update({ where: { id: ctx.me.id }, data: { whatsappNumber: v.number, whatsappConnectedAt: new Date() } });
  }),
  /** Asks the WhatsApp server for a QR code. */
  linkWhatsApp: action(z.object({ confirm: z.literal(true) }), async (_, { tx, me }) => {
    const link = await tx.whatsAppLink.findUnique({ where: { userId: me.id } });
    if (link?.status === "STOPPING") refuse("The old link is still being ended. Try again in a moment.", 409);
    if (link && link.status !== "OFF") return;
    await tx.whatsAppLink.upsert({ where: { userId: me.id }, create: { userId: me.id }, update: { status: "WAITING", qr: null, problem: "" } });
  }),
  disconnectWhatsApp: action(z.object({}), async (_, ctx) => { await turnOff(ctx.tx, ctx.me.id); }),
  setAutoAdd: action(z.object({ on: z.boolean() }), async (v, ctx) => { allow(ctx.me, "/clients"); await ctx.tx.user.update({ where: { id: ctx.me.id }, data: { whatsappAutoAdd: v.on } }); }),
  /** Someone wrote who is not in the CRM yet. */
  addSender: action(z.object({ id, name: required("the name", 100, 2), kind: z.enum(["BUYER", "TENANT", "OWNER", "INVESTOR"]), language: text(30) }), async (v, ctx) => {
    const { tx, me } = ctx;
    const sender = found(await tx.unknownSender.findFirst({ where: { id: v.id, userId: me.id } }));
    const client = await saveClient({ name: v.name, kind: v.kind, language: v.language || "English", phone: sender.phone, email: "", nationality: "", agentId: me.id, notes: "Wrote on WhatsApp", optIn: false }, ctx);
    await tx.unknownSender.delete({ where: { id: sender.id } });
    // They wrote first, so we may answer.
    return (await tx.chat.create({ data: { companyId: me.companyId, userId: me.id, clientId: client.id, clientWrote: true } })).id;
  }),
  hideSender: action(z.object({ id }), async (v, ctx) => { await ctx.tx.unknownSender.updateMany({ where: { id: v.id, userId: ctx.me.id }, data: { hidden: true, name: "" } }); }),
  setMyAi: action(z.object({ aiMode: aiMode.optional(), aiCalls: z.boolean().optional(), aiInstructions: z.string().trim().max(2000).optional() }), async (v, ctx) => { await ctx.tx.user.update({ where: { id: ctx.me.id }, data: v }); }),

  // ---------- Chats ----------
  openChat: action(z.object({ clientId: id }), async (v, ctx) => {
    const client = await one.client(ctx, v.clientId);
    const key = { userId: ctx.me.id, clientId: client.id };
    const old = await ctx.tx.chat.findUnique({ where: { userId_clientId: key } });
    if (old) return old.id;
    allowRecord(ctx.me, "/clients", client.agentId);
    return (await ctx.tx.chat.create({ data: { ...key, companyId: ctx.me.companyId } })).id;
  }),
  readChat: action(chatId, async (v, ctx) => { await ctx.tx.chat.updateMany({ where: { id: v.chatId, userId: ctx.me.id }, data: { unread: 0 } }); }),
  sendMessage: action(chatId.extend({ body: required("a message", 4000) }), async (v, ctx) => {
    const { tx, me } = ctx;
    const chat = await one.ownChat(ctx, v.chatId);
    if (!me.whatsappNumber) refuse("Connect your WhatsApp first");
    // Writing first to people who never agreed is what gets a number blocked.
    if (!chat.client.optIn && !chat.clientWrote) refuse("This client has not agreed to WhatsApp messages");
    await personReplied(tx, { ...chat, user: me, company: ctx.company }, v.body);
  }),
  setChatAi: action(chatId.extend({ aiMode: aiMode.nullable() }), async (v, ctx) => { const chat = await one.ownChat(ctx, v.chatId); await ctx.tx.chat.update({ where: { id: chat.id }, data: { aiMode: v.aiMode, handover: null, ...(v.aiMode === "OFF" ? { draft: null } : {}) } }); }),
  giveBackToAi: action(chatId, async (v, ctx) => { const chat = await one.ownChat(ctx, v.chatId); await ctx.tx.chat.update({ where: { id: chat.id }, data: { handover: null } }); }),
  dropDraft: action(chatId, async (v, ctx) => { const chat = await one.ownChat(ctx, v.chatId); await ctx.tx.chat.update({ where: { id: chat.id }, data: { draft: null } }); }),
  /** Test mode: plays the client. */
  testClientMessage: action(chatId.extend({ body: required("a message", 1000) }), async (v, ctx) => {
    const chat = await one.ownChat(ctx, v.chatId);
    testOnly(ctx.me);
    const messageId = await receive(ctx.tx, chat.id, v.body);
    ctx.later(() => answerClient(chat.id, messageId));
  }),
  testMissedCall: action(chatId, async (v, ctx) => {
    const chat = await one.ownChat(ctx, v.chatId);
    testOnly(ctx.me);
    const said = await missedCall(ctx.tx, { ...chat, user: ctx.me, company: ctx.company });
    if (said) ctx.later(() => speakMessage(said));
  }),

  // ---------- Calls ----------
  logCall: action(z.object({ clientId: id, direction: z.enum(["IN", "OUT"]), channel: z.enum(["PHONE", "WHATSAPP"]), outcome: z.enum(["ANSWERED", "MISSED"]), minutes: z.number().min(0).max(600), summary: text(2000) }), async ({ minutes, clientId, ...v }, ctx) => {
    const client = await one.client(ctx, clientId);
    allowRecord(ctx.me, "/clients", client.agentId);
    await ctx.tx.call.create({ data: { ...v, clientId, companyId: ctx.me.companyId, userId: ctx.me.id, seconds: v.outcome === "ANSWERED" ? Math.round(minutes * 60) : 0 } });
  }),

  // ---------- Settings ----------
  saveCompany: action(z.object({ name: required("the name", 100), orn: text(20), trn: z.union([z.literal(""), z.string().regex(/^\d{15}$/, "A tax number has 15 digits")]), phone: text(30), address: text(200), permitWarningDays: whole("the days", 1, 90), defaultCommission: share, defaultAgentShare: share }), async (v, ctx) => {
    owner(ctx.me);
    await ctx.tx.company.update({ where: { id: ctx.me.companyId }, data: v });
    await ctx.log("changed the company settings");
  }),
  saveAssistant: action(assistantInput, async (v, ctx) => {
    manager(ctx.me);
    await ctx.tx.company.update({ where: { id: ctx.me.companyId }, data: { assistant: v } });
    await ctx.log("changed the AI assistant");
  }),
};
export type ActionName = keyof typeof actions;

export async function runAction(me: User, name: string, body: unknown, after: (work: () => Promise<unknown>) => void) {
  if (!Object.hasOwn(actions, name)) refuse("Not found", 404);
  const { input, run } = actions[name as ActionName];
  const value = input.parse(body);
  const jobs: (() => Promise<unknown>)[] = [];
  const result = await db.$transaction(async (tx) => {
    // One change at a time per company: numbers, double deals and clashing viewings cannot slip through.
    await tx.$queryRaw`SELECT "id" FROM "Company" WHERE "id" = ${me.companyId} FOR UPDATE`;
    const company = await tx.company.findUniqueOrThrow({ where: { id: me.companyId } });
    // The person may have been changed while this request waited.
    const fresh = await tx.user.findUniqueOrThrow({ where: { id: me.id } });
    if (!fresh.active) refuse("This account is not active", 403);
    return run(value, { tx, me: fresh, company, log: (line) => tx.activity.create({ data: { companyId: me.companyId, userId: me.id, text: line } }), later: (work) => jobs.push(work) });
  }, { timeout: 20_000, maxWait: 10_000 }).catch((error: unknown) => {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return refuse("This already exists", 409);
    throw error;
  });
  for (const job of jobs) after(job);
  return result ?? null;
}
