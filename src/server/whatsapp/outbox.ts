/** Messages that wait to be sent to a real phone. */
import { db } from "../db";

const TOO_OLD = { AI: 30 * 60_000, PERSON: 24 * 3_600_000 };
export type Waiting = Awaited<ReturnType<typeof nextMessages>>[number];

export async function nextMessages(userIds: string[]) {
  if (!userIds.length) return [];
  const now = Date.now();
  // An answer that comes hours late confuses more than it helps.
  await db.message.updateMany({ where: { delivery: { in: ["PENDING", "HELD"] }, author: "AI", at: { lt: new Date(now - TOO_OLD.AI) } }, data: { delivery: "FAILED" } });
  await db.message.updateMany({ where: { delivery: "PENDING", author: "PERSON", at: { lt: new Date(now - TOO_OLD.PERSON) } }, data: { delivery: "FAILED" } });
  const found = await db.message.findMany({ where: { delivery: "PENDING", chat: { userId: { in: userIds }, user: { whatsappLive: true, active: true } } }, orderBy: { at: "asc" }, take: 50, include: { voice: true, chat: { select: { userId: true, number: true, user: { select: { whatsappNumber: true } }, client: { select: { phone: true } } } } } });
  // Never from another number than the one the chat belongs to.
  return found.filter((m) => m.chat.number === m.chat.user.whatsappNumber);
}
/** False when the message was taken back or somebody else has it. The id is saved first, so a crash cannot send it twice under two names. */
export async function claim(id: string, waId: string) {
  return (await db.message.updateMany({ where: { id, delivery: "PENDING", chat: { user: { whatsappLive: true, active: true } } }, data: { delivery: "SENDING", waId } })).count === 1;
}
export const setDelivery = (id: string, delivery: "SENT" | "PENDING" | "FAILED") => db.message.updateMany({ where: { id, delivery: "SENDING" }, data: { delivery } });
/** After a crash: what was being sent goes out again under the same id. */
export async function releaseStuck(userId: string) {
  const me = await db.user.findUnique({ where: { id: userId }, select: { whatsappNumber: true } });
  if (me?.whatsappNumber) await db.message.updateMany({ where: { delivery: "SENDING", chat: { userId, number: me.whatsappNumber } }, data: { delivery: "PENDING" } });
}
