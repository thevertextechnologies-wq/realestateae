import { createHash, randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { cookies } from "next/headers";
import { z } from "zod";
import type { User } from "@/generated/prisma/client";
import { isPersonal, passwordRules } from "@/lib/password";
import { db } from "./db";
import { ApiError, refuse } from "./errors";

const COOKIE = "estate_session";
const DAYS = 7;
const sha = (value: string) => createHash("sha256").update(value).digest("hex");

// bcrypt reads only the first 72 bytes, so longer passwords are refused.
export const passwordSchema = z.string().max(200, "The password is too long")
  .refine((v) => Buffer.byteLength(v) <= 72, "The password is too long")
  .superRefine((v, ctx) => { const missing = passwordRules.find((r) => !r.ok(v)); if (missing) ctx.addIssue({ code: "custom", message: `The password is not strong enough. Needed: ${missing.text.toLowerCase()}` }); });
export const notPersonal = (password: string, name: string, email: string) => { if (isPersonal(password, name, email)) refuse("The password must not contain the name or email"); };
export const hashPassword = (password: string) => bcrypt.hash(password, 12);
let dummy: Promise<string> | undefined;
/** Always does the slow work, so the time does not tell which emails exist. */
export async function checkPassword(password: string, hash?: string) {
  const same = await bcrypt.compare(password, hash ?? (await (dummy ??= hashPassword(randomBytes(12).toString("hex")))));
  return same && hash !== undefined;
}

/** Counted in the database, so it holds across servers. */
export async function limit(name: string, max: number, minutes: number) {
  const key = sha(name), now = new Date(), resetAt = new Date(now.getTime() + minutes * 60_000);
  const [row] = await db.$queryRaw<{ count: number }[]>`
    INSERT INTO "RateLimit" AS r ("key", "count", "resetAt") VALUES (${key}, 1, ${resetAt})
    ON CONFLICT ("key") DO UPDATE SET
      "count" = CASE WHEN r."resetAt" <= ${now} THEN 1 ELSE r."count" + 1 END,
      "resetAt" = CASE WHEN r."resetAt" <= ${now} THEN ${resetAt} ELSE r."resetAt" END
    RETURNING "count"`;
  if (row.count > max) throw new ApiError(429, "Too many attempts. Please try again later.");
}

export async function signIn(email: string, password: string) {
  const user = await db.user.findUnique({ where: { email } });
  if (!(await checkPassword(password, user?.passwordHash)) || !user) return refuse("Wrong email or password", 401);
  if (!user.active) return refuse("This account is not active. Please contact your manager.", 403);
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + DAYS * 86_400_000);
  await db.$transaction([
    db.session.deleteMany({ where: { userId: user.id, expiresAt: { lt: new Date() } } }),
    db.session.create({ data: { tokenHash: sha(token), userId: user.id, expiresAt } }),
  ]);
  return { token, expiresAt };
}
export async function setCookie(token: string, expires: Date) {
  (await cookies()).set(COOKIE, token, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production" && !process.env.ALLOW_HTTP, path: "/", expires });
}

const tokenHash = async () => { const token = (await cookies()).get(COOKIE)?.value; return token ? sha(token) : null; };
/** Role and company always come fresh from the database. */
export async function requireUser(allowOldPassword = false): Promise<User> {
  const hash = await tokenHash();
  const row = hash ? await db.session.findUnique({ where: { tokenHash: hash }, include: { user: true } }) : null;
  if (!row || row.expiresAt <= new Date() || !row.user.active) throw new ApiError(401, "Please sign in", "SIGN_IN");
  if (row.user.mustChangePassword && !allowOldPassword) throw new ApiError(403, "Please choose your own password first", "CHANGE_PASSWORD");
  return row.user;
}
export async function signOut() {
  const hash = await tokenHash();
  if (hash) await db.session.deleteMany({ where: { tokenHash: hash } });
  (await cookies()).delete(COOKIE);
}
export async function changePassword(user: User, current: string, next: string) {
  await limit(`password:${user.id}`, 10, 15);
  if (!(await checkPassword(current, user.passwordHash))) refuse("Your current password is not correct");
  if (current === next) refuse("Choose a different password");
  notPersonal(next, user.name, user.email);
  const hash = await tokenHash();
  await db.$transaction([
    db.user.update({ where: { id: user.id }, data: { passwordHash: await hashPassword(next), mustChangePassword: false } }),
    // Every other device has to sign in again.
    db.session.deleteMany({ where: { userId: user.id, ...(hash ? { tokenHash: { not: hash } } : {}) } }),
  ]);
}
