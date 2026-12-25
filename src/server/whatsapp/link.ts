/** The state of each phone link, as the CRM shows it. */
import type { LinkStatus } from "@/generated/prisma/client";
import { cleanPhone } from "@/lib/phone";
import { db, type Tx } from "../db";
import { forgetKeys } from "./keys";

const LEASE_MS = 30_000;
/** Only one WhatsApp server may run. Returns false when another one is alive. */
export async function holdLease(instance: string) {
  const seenAt = new Date();
  const [row] = await db.$queryRaw<{ instance: string }[]>`
    INSERT INTO "WhatsAppServer" AS s ("id", "instance", "seenAt") VALUES (1, ${instance}, ${seenAt})
    ON CONFLICT ("id") DO UPDATE SET "instance" = ${instance}, "seenAt" = ${seenAt} WHERE s."instance" = ${instance} OR s."seenAt" < ${new Date(Date.now() - LEASE_MS)}
    RETURNING "instance"`;
  return !!row;
}
export const dropLease = (instance: string) => db.whatsAppServer.deleteMany({ where: { instance } });
export const serverOnline = async () => ((await db.whatsAppServer.findUnique({ where: { id: 1 } }))?.seenAt.getTime() ?? 0) > Date.now() - LEASE_MS;

export const setLink = (userId: string, status: LinkStatus, more: { qr?: string | null; problem?: string } = {}) =>
  // A link the user is ending must not come back to life. The QR code never stays after its moment.
  db.whatsAppLink.updateMany({ where: { userId, status: { not: "STOPPING" } }, data: { status, qr: null, problem: "", ...more } });

/** The phone is linked. Returns why not when the number cannot be used. */
export async function linked(userId: string, number: string): Promise<string | null> {
  const phone = cleanPhone(`+${number}`);
  if (!phone) return "WhatsApp did not give a phone number";
  const other = await db.user.findFirst({ where: { whatsappNumber: phone, NOT: { id: userId } } });
  if (other) return "This number is already connected to another person";
  const me = await db.user.findUniqueOrThrow({ where: { id: userId } });
  await db.user.update({ where: { id: userId }, data: { whatsappNumber: phone, whatsappLive: true, whatsappConnectedAt: me.whatsappLive && me.whatsappNumber === phone ? me.whatsappConnectedAt : new Date() } });
  // "The client wrote" from test mode is not a permission to write to a real person.
  if (!me.whatsappLive) await db.chat.updateMany({ where: { userId, number: phone, clientWrote: true, AND: [{ messages: { some: {} } }, { messages: { none: { author: "CLIENT", waId: { not: null } } } }] }, data: { clientWrote: false } });
  await setLink(userId, "CONNECTED");
  return null;
}
/** Nothing of this user goes to a phone any more. */
export async function turnOff(tx: Tx, userId: string) {
  await tx.user.update({ where: { id: userId }, data: { whatsappNumber: null, whatsappConnectedAt: null, whatsappLive: false } });
  await tx.message.updateMany({ where: { chat: { userId }, delivery: { in: ["HELD", "PENDING"] } }, data: { delivery: "FAILED" } });
  // An ordered call must not go out from the next number.
  await tx.call.updateMany({ where: { userId, state: "WAITING" }, data: { state: "DONE", summary: "Not placed: WhatsApp was unlinked" } });
  await tx.whatsAppLink.updateMany({ where: { userId, status: { not: "OFF" } }, data: { status: "STOPPING", qr: null, problem: "" } });
}
/** The link is over: the login is deleted for good. */
export async function unlinked(userId: string, problem = "") {
  await forgetKeys(userId);
  await db.$transaction(async (tx) => { await turnOff(tx, userId); await tx.whatsAppLink.updateMany({ where: { userId }, data: { status: "OFF", qr: null, problem } }); });
}
