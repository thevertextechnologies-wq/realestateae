/** Offices, check-in and check-out. Same database rules as api.test.ts. */
import { execSync } from "node:child_process";
import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import type { User } from "../src/generated/prisma/client";

const url = process.env.TEST_DATABASE_URL ?? "";
if (!/@(localhost|127\.0\.0\.1)[:/]/.test(url)) throw new Error("TEST_DATABASE_URL must be a local database: the tests delete everything in it");
process.env.DATABASE_URL = process.env.DIRECT_URL = url;

let db: typeof import("../src/server/db").db, actions: typeof import("../src/server/actions"), state: typeof import("../src/server/state"), at: typeof import("../src/server/attendance"), format: typeof import("../src/lib/format");
const u: Record<string, User> = {};
const run = async (who: string, name: string, input: object) => actions.runAction(await db.user.findUniqueOrThrow({ where: { id: u[who].id } }), name, input, () => {}) as Promise<string>;
const see = async (who: string) => state.loadState(await db.user.findUniqueOrThrow({ where: { id: u[who].id } }));
const marina = { latitude: 25.0805, longitude: 55.1403 }, spot = (north = 0, accuracy = 10) => ({ latitude: marina.latitude + north / 111_195, longitude: marina.longitude, accuracy });
const office = (more = {}) => ({ name: "Marina", kind: "OFFICE", address: "", ...marina, radiusM: 100, ...more });
const month = () => format.isoDay(Date.now()).slice(0, 7);

before(async () => { execSync("npx prisma migrate deploy", { stdio: "pipe", env: process.env }); db = (await import("../src/server/db")).db; actions = await import("../src/server/actions"); state = await import("../src/server/state"); at = await import("../src/server/attendance"); format = await import("../src/lib/format"); });
beforeEach(async () => {
  await db.$executeRawUnsafe(`TRUNCATE "Company", "RateLimit" CASCADE`);
  for (const name of ["a", "b"]) {
    const company = await db.company.create({ data: { name, assistant: {} } });
    for (const [key, role] of [["owner", "OWNER"], ["manager", "MANAGER"], ["agent", "AGENT"], ["agent2", "AGENT"]] as const)
      u[name === "a" ? key : `other-${key}`] = await db.user.create({ data: { companyId: company.id, name: key, email: `${key}@${name}.test`, passwordHash: "x", mustChangePassword: false, role } });
  }
});
after(() => db.$disconnect());

test("only the owner sets offices, and only in their own company", async () => {
  await assert.rejects(run("agent", "checkIn", { position: spot() }), /No office/);
  for (const who of ["manager", "agent"]) await assert.rejects(run(who, "saveOffice", office()), /Only the owner/);
  await run("owner", "saveOffice", office()); await run("owner", "saveOffice", office({ name: "Deira", kind: "BRANCH", latitude: 25.27 }));
  const { offices } = await see("agent");
  assert.deepEqual(offices.map((o) => [o.name, o.kind]), [["Marina", "OFFICE"], ["Deira", "BRANCH"]]);
  assert.equal((await see("other-owner")).offices.length, 0);
  await assert.rejects(run("other-owner", "deleteOffice", { id: offices[0].id }), /no longer exists/);
  await assert.rejects(run("other-owner", "saveOffice", office({ id: offices[0].id })), /no longer exists/);
  await assert.rejects(run("owner", "saveOffice", office({ radiusM: 5 })));
});
test("check in at the office, or outside with a reason; check out anywhere", async () => {
  await run("owner", "saveOffice", office());
  await assert.rejects(run("agent", "checkIn", { position: spot(500) }), /500 m from Marina/);
  await assert.rejects(run("agent", "checkIn", { position: spot(0, 900) }), /GPS/);
  await run("agent", "checkIn", { position: spot(120, 40) });
  await assert.rejects(run("agent", "checkIn", { position: spot() }), /already/);
  await run("agent2", "checkIn", { position: spot(5000), note: "Viewing" });
  const seen = (await see("manager")).present;
  const [one, two] = [seen.find((a) => a.userId === u.agent.id)!, seen.find((a) => a.userId === u.agent2.id)!];
  assert.deepEqual([one.inOffice, two.inOffice, two.note, two.inPlace!.away, two.inPlace!.near], ["Marina", "", "Viewing", 5000, "Marina"]);
  await run("agent", "checkOut", { position: null }); await run("agent2", "checkOut", { position: spot() });
  await assert.rejects(run("agent", "checkOut", { position: null }), /not checked in/);
  const rows = await db.attendance.findMany();
  assert.deepEqual([rows.every((r) => r.outAt), rows.find((r) => r.userId === u.agent2.id)!.outOffice], [true, "Marina"]);
  await run("owner", "deleteOffice", { id: (await see("owner")).offices[0].id });
  assert.equal((await see("agent")).present[0].inOffice, "Marina", "past attendance keeps the name");
});
test("two taps at once check in once", async () => {
  await run("owner", "saveOffice", office());
  const all = await Promise.allSettled([1, 2, 3].map(() => run("agent", "checkIn", { position: spot() })));
  assert.deepEqual([all.filter((r) => r.status === "fulfilled").length, await db.attendance.count()], [1, 1]);
});
test("people see themselves, managers the team, and nobody another company", async () => {
  await run("owner", "saveOffice", office());
  for (const who of ["agent", "agent2", "manager"]) await run(who, "checkIn", { position: spot() });
  const count = async (who: string) => [(await see(who)).present.length, (await at.loadMonth(u[who], month())).rows.length];
  assert.deepEqual([await count("owner"), await count("manager"), await count("agent"), await count("other-owner")], [[3, 3], [3, 3], [1, 1], [0, 0]]);
  for (const bad of [null, "", "2026-13", "x"]) await assert.rejects(at.loadMonth(u.owner, bad), /Choose a month/);
});
test("late, forgotten and corrected", async () => {
  await run("owner", "saveOffice", office()); await assert.rejects(run("manager", "setWorkStart", { workStart: "09:00" }), /Only the owner/);
  await run("owner", "setWorkStart", { workStart: "09:00" });
  const day = format.addDays(format.isoDay(Date.now()), -2), when = (clock: string) => new Date(format.fromDubai(day, clock)), base = { companyId: u.agent.companyId, inOffice: "Marina", workStart: "09:00" };
  const mine = await db.attendance.create({ data: { ...base, userId: u.agent.id, inAt: when("09:25") } }), boss = await db.attendance.create({ data: { ...base, userId: u.manager.id, inAt: when("09:08"), outAt: when("18:00") } });
  const rows = (await at.loadMonth(u.owner, day.slice(0, 7))).rows, of = (id: string) => rows.find((r) => r.id === id)!;
  assert.deepEqual([of(mine.id).late, of(mine.id).forgot, of(boss.id).late, of(boss.id).forgot], [25, true, 0, false]);
  assert.equal((await see("owner")).present.length, 0);
  await run("agent", "checkIn", { position: spot() });
  await assert.rejects(run("agent", "correctAttendance", { id: mine.id, from: "09:00", until: "18:00" }), /owner or a manager/);
  await assert.rejects(run("manager", "correctAttendance", { id: boss.id, from: "08:00", until: "18:00" }), /Ask the owner/);
  await assert.rejects(run("other-owner", "deleteAttendance", { id: mine.id }), /no longer exists/);
  await run("manager", "correctAttendance", { id: mine.id, from: "20:00", until: "01:00" });
  const fixed = await db.attendance.findUniqueOrThrow({ where: { id: mine.id } });
  assert.deepEqual([fixed.corrected, fixed.outAt!.getTime() - fixed.inAt.getTime()], [true, 5 * 3_600_000]);
  await run("owner", "deleteAttendance", { id: mine.id });
  assert.equal(await db.attendance.count({ where: { id: mine.id } }), 0);
});
