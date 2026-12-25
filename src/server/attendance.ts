/** Who is at work, where and since when. The place is saved only when someone checks in or out. */
import { z } from "zod";
import type { Attendance as Row, Prisma, User } from "@/generated/prisma/client";
import { fromDubai, isoDay } from "@/lib/format";
import { MAX_ACCURACY, metres, nearest, type Position } from "@/lib/place";
import type { Attendance, Place } from "@/lib/types";
import { action, clock, colleague, found, id, manager, owner, required, text, today, type Context } from "./action-kit";
import { db } from "./db";
import { refuse } from "./errors";
import { isManager } from "./people";

const DAY = 86_400_000, MINUTE = 60_000, GRACE = 10;
/** A forgotten check-out does not stop the next check-in after this long. */
const OPEN = 16 * 60 * MINUTE;
const openSince = () => new Date(Date.now() - OPEN);
const stillIn = (userId: string) => ({ userId, outAt: null, inAt: { gt: openSince() } });

function lateBy(r: Row) {
  if (!r.workStart) return 0;
  const minutes = Math.floor((r.inAt.getTime() - fromDubai(isoDay(r.inAt.getTime()), r.workStart)) / MINUTE);
  return minutes > GRACE ? minutes : 0;
}
const shape = (r: Row): Attendance => ({
  id: r.id, userId: r.userId, inAt: r.inAt.getTime(), inOffice: r.inOffice, inPlace: r.inPlace as Place | null, note: r.note, outAt: r.outAt?.getTime() ?? null, outOffice: r.outOffice, outPlace: r.outPlace as Place | null,
  late: lateBy(r), forgot: !r.outAt && r.inAt <= openSince(), corrected: r.corrected,
});
/** Managers see the team, everyone else only themselves. */
const mayRead = (me: User): Prisma.AttendanceWhereInput => ({ companyId: me.companyId, ...(isManager(me) ? {} : { userId: me.id }) });

export async function loadPresent(me: User) {
  const [offices, rows] = await Promise.all([
    db.office.findMany({ where: { companyId: me.companyId }, orderBy: [{ kind: "asc" }, { name: "asc" }] }),
    db.attendance.findMany({ where: { ...mayRead(me), OR: [{ inAt: { gte: new Date(fromDubai(today(), "00:00")) } }, { outAt: null, inAt: { gt: openSince() } }] }, orderBy: { inAt: "desc" } }),
  ]);
  return { offices: offices.map((o) => ({ id: o.id, name: o.name, kind: o.kind, address: o.address, latitude: o.latitude, longitude: o.longitude, radiusM: o.radiusM })), present: rows.map(shape) };
}
/** One month, "2026-12". */
export async function loadMonth(me: User, month: string | null): Promise<{ rows: Attendance[] }> {
  if (!month || !/^20\d{2}-(0[1-9]|1[0-2])$/.test(month)) return refuse("Choose a month");
  const [y, m] = month.split("-").map(Number), next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
  const rows = await db.attendance.findMany({ where: { ...mayRead(me), inAt: { gte: new Date(fromDubai(`${month}-01`, "00:00")), lt: new Date(fromDubai(`${next}-01`, "00:00")) } }, orderBy: { inAt: "desc" }, take: 5000 });
  return { rows: rows.map(shape) };
}

const latitude = z.number().min(-90).max(90), longitude = z.number().min(-180).max(180);
const position = z.object({ latitude, longitude, accuracy: z.number().min(0) });
async function placeOf({ tx, me }: Context, at: Position) {
  const near = nearest(await tx.office.findMany({ where: { companyId: me.companyId } }), at);
  return { office: near?.inside ? near.office.name : "", place: { latitude: at.latitude, longitude: at.longitude, away: near?.away ?? 0, near: near?.office.name ?? "" } satisfies Place, near };
}
/** Nobody corrects their own hours, except the owner. */
async function record(ctx: Context, x: string) {
  manager(ctx.me);
  const r = found(await ctx.tx.attendance.findFirst({ where: { id: x, companyId: ctx.me.companyId } }));
  if (ctx.me.role !== "OWNER" && r.userId === ctx.me.id) refuse("Ask the owner to correct your own hours", 403);
  return r;
}

export const attendanceActions = {
  checkIn: action(z.object({ position, note: text(200) }), async (v, ctx) => {
    const { tx, me, company } = ctx;
    if (await tx.attendance.findFirst({ where: stillIn(me.id) })) refuse("You are checked in already", 409);
    const { office, place, near } = await placeOf(ctx, v.position);
    if (!near) return refuse("No office has been set up yet. The owner adds one under Attendance.");
    if (v.position.accuracy > MAX_ACCURACY) refuse(`Your device knows its place only to ${metres(Math.round(v.position.accuracy))}. Use your phone, turn on GPS and try again.`);
    if (!office && !v.note) refuse(`You are ${metres(near.away)} from ${near.office.name}. Say why you work outside, or check in when you are there.`);
    // Coming back after a break is not a late arrival.
    const first = !(await tx.attendance.findFirst({ where: { userId: me.id, inAt: { gte: new Date(fromDubai(today(), "00:00")) } } }));
    await tx.attendance.create({ data: { companyId: me.companyId, userId: me.id, workStart: first ? company.workStart : "", inOffice: office, inPlace: place, note: office ? "" : v.note } });
  }),
  /** Works anywhere, also without a position, so nobody is stuck. Managers see where it was. */
  checkOut: action(z.object({ position: position.nullable() }), async (v, ctx) => {
    const open = await ctx.tx.attendance.findFirst({ where: stillIn(ctx.me.id), orderBy: { inAt: "desc" } });
    if (!open) return refuse("You are not checked in", 409);
    const at = v.position && v.position.accuracy <= MAX_ACCURACY ? await placeOf(ctx, v.position) : null;
    await ctx.tx.attendance.update({ where: { id: open.id }, data: { outAt: new Date(), outOffice: at?.office ?? "", ...(at ? { outPlace: at.place } : {}) } });
  }),
  saveOffice: action(z.object({ id: id.optional(), name: required("a name", 80, 2), kind: z.enum(["OFFICE", "BRANCH"]), address: text(200), latitude, longitude, radiusM: z.number().int().min(30, "The radius is at least 30 metres").max(2000, "The radius is at most 2000 metres") }), async ({ id: x, ...v }, ctx) => {
    owner(ctx.me);
    const { companyId } = ctx.me;
    if (x) { found(await ctx.tx.office.findFirst({ where: { id: x, companyId } })); await ctx.tx.office.update({ where: { id: x }, data: v }); }
    else await ctx.tx.office.create({ data: { ...v, companyId } });
    await ctx.log(`saved the office ${v.name}`);
  }),
  deleteOffice: action(z.object({ id }), async (v, ctx) => {
    owner(ctx.me);
    const office = found(await ctx.tx.office.findFirst({ where: { id: v.id, companyId: ctx.me.companyId } }));
    await ctx.tx.office.delete({ where: { id: office.id } });
    await ctx.log(`deleted the office ${office.name}`);
  }),
  setWorkStart: action(z.object({ workStart: z.union([z.literal(""), clock]) }), async (v, ctx) => {
    owner(ctx.me);
    await ctx.tx.company.update({ where: { id: ctx.me.companyId }, data: v });
    await ctx.log("changed the start of the working day");
  }),
  /** Times on the day of the check-in. A check-out before the check-in means after midnight. */
  correctAttendance: action(z.object({ id, from: clock, until: z.union([z.literal(""), clock]) }), async (v, ctx) => {
    const r = await record(ctx, v.id), day = isoDay(r.inAt.getTime()), inAt = fromDubai(day, v.from);
    let outAt = v.until ? fromDubai(day, v.until) : null;
    if (outAt && outAt <= inAt) outAt += DAY;
    if (inAt > Date.now() || (outAt && outAt > Date.now())) refuse("These times are in the future");
    await ctx.tx.attendance.update({ where: { id: r.id }, data: { inAt: new Date(inAt), outAt: outAt ? new Date(outAt) : null, corrected: true } });
    await ctx.log(`corrected the hours of ${(await colleague(ctx, r.userId)).name} on ${day}`);
  }),
  deleteAttendance: action(z.object({ id }), async (v, ctx) => {
    const r = await record(ctx, v.id);
    await ctx.tx.attendance.delete({ where: { id: r.id } });
    await ctx.log(`deleted the hours of ${(await colleague(ctx, r.userId)).name} on ${isoDay(r.inAt.getTime())}`);
  }),
};
