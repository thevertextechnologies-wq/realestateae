/** What every change uses: input checks and who may do it. */
import { z } from "zod";
import type { Company, User } from "@/generated/prisma/client";
import { canOpen } from "@/lib/config";
import { isoDay } from "@/lib/format";
import { cleanPhone } from "@/lib/phone";
import type { Tx } from "./db";
import { refuse } from "./errors";
import { isManager } from "./people";

export type Context = { tx: Tx; me: User; company: Company; log: (text: string) => Promise<unknown>; /** Runs once the change is saved. */ later: (work: () => Promise<unknown>) => void };
export const action = <S extends z.ZodType>(input: S, run: (v: z.output<S>, ctx: Context) => Promise<unknown>) => ({ input, run: run as (v: unknown, ctx: Context) => Promise<unknown> });

// ---------- Input ----------
export const id = z.string().min(1).max(40);
export const text = (max: number) => z.string().trim().max(max, `Use at most ${max} characters`).default("");
export const required = (label: string, max: number, min = 1) => z.string().trim().min(min, `Enter ${label}`).max(max);
export const day = z.string().refine((v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().startsWith(v), "Enter a valid date");
export const optionalDay = z.union([z.literal(""), z.null(), day]).default(null).transform((v) => v || null);
export const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Enter a valid time");
export const whole = (label: string, min = 0, max = 2_000_000_000) => z.number({ error: `Enter ${label}` }).int(`Enter ${label} as a whole number`).min(min, `Enter ${label}`).max(max, `${label} is too high`);
export const share = z.number({ error: "Enter a percentage" }).min(0).max(100, "A percentage cannot be above 100");
export const phone = z.string().transform((v, ctx) => {
  const clean = cleanPhone(v);
  if (!clean) { ctx.addIssue({ code: "custom", message: "Enter the phone number with its country code, for example +971 50 123 4567" }); return z.NEVER; }
  return clean;
});
export const email = z.string().trim().toLowerCase().max(150).pipe(z.email("Enter a valid email address"));
export const optionalEmail = z.union([z.literal(""), email]).default("");
export const role = z.enum(["OWNER", "MANAGER", "AGENT", "COORDINATOR", "ACCOUNTANT"]);
export const purpose = z.enum(["SALE", "RENT"]);
export const source = z.enum(["PROPERTY_FINDER", "BAYUT", "DUBIZZLE", "WHATSAPP", "WEBSITE", "REFERRAL", "WALK_IN"]);
export const stage = z.enum(["NEW", "CONTACTED", "VIEWING", "OFFER", "WON", "LOST"]);
export const aiMode = z.enum(["OFF", "SUGGEST", "AUTO"]);

// ---------- Rules ----------
export const found = <T>(row: T | null): T => row ?? refuse("This record no longer exists", 404);
export const allow = (me: User, path: string) => { if (!canOpen(me.role, path)) refuse("Your role does not allow this", 403); };
/** Agents only change their own records. */
export function allowRecord(me: User, path: string, agentId: string) {
  allow(me, path);
  if (me.role === "AGENT" && agentId !== me.id) refuse("This belongs to another agent", 403);
}
export const manager = (me: User) => { if (!isManager(me)) refuse("Only the owner or a manager can do this", 403); };
export const owner = (me: User) => { if (me.role !== "OWNER") refuse("Only the owner can do this", 403); };
/** On a linked phone, a test would send the AI's answer to the real client. */
export const testOnly = (me: User) => { if (!me.whatsappNumber) refuse("Turn on test mode in Settings first"); if (me.whatsappLive) refuse("Tests are only for test mode: your real phone is linked"); };
export const minutesSince = (d: Date) => Math.max(1, Math.round((Date.now() - d.getTime()) / 60_000));
export const today = () => isoDay(Date.now());
export const colleague = async ({ tx, me }: Context, userId: string) => found(await tx.user.findFirst({ where: { id: userId, companyId: me.companyId } }));
export const activeColleague = async (ctx: Context, userId: string) => { const u = await colleague(ctx, userId); return u.active ? u : refuse(`${u.name} is no longer active`); };
