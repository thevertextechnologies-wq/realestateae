/** Who the AI may call, and the orders for it. The WhatsApp server places them, see whatsapp/calls.ts. */
import type { Prisma } from "@/generated/prisma/client";
import { fromDubai, isoDay } from "@/lib/format";
import { insideHours } from "@/lib/pipeline";
import type { AgentChat } from "./agent";
import type { Tx } from "./db";
import { voiceReady } from "./voice";

const DAY = 86_400_000;
/** The UAE allows marketing calls only in these hours. */
export const CALL_HOURS = { hoursFrom: "09:00", hoursTo: "18:00" };
const PER_DAY = 20, PER_CLIENT = 10;
export const OPEN = { state: { not: "DONE" as const } };

/** Why the AI cannot call this client now, or null. The user reads it. */
export async function whyNoCall(tx: Tx, { user, client, clientWrote }: AgentChat): Promise<string | null> {
  if (!voiceReady()) return "The voice service is not set up";
  if (!user.whatsappLive) return "Link your phone in Settings first";
  if (!user.aiLive) return "Turn on live AI calls in Settings first";
  if (client.noFollowUps) return "This client does not want automatic calls";
  if (!client.optIn && !clientWrote) return "This client has not agreed to calls";
  const now = Date.now(), wrote = await tx.message.findFirst({ where: { author: "CLIENT", at: { gt: new Date(now - DAY) }, chat: { userId: user.id, clientId: client.id } } });
  if (!wrote && insideHours(now, CALL_HOURS) > now) return "The AI may only call between 9:00 and 18:00 in Dubai, unless the client wrote in the last 24 hours";
  const mine = { userId: user.id, byAi: true, direction: "OUT" as const }, today = { gte: new Date(fromDubai(isoDay(now), "00:00")) };
  if (await tx.call.findFirst({ where: { userId: user.id, clientId: client.id, ...OPEN } })) return "The AI is already calling this client";
  if ((await tx.call.count({ where: { ...mine, clientId: client.id, at: today } })) >= PER_CLIENT) return "The AI has called this client often enough today";
  if ((await tx.call.count({ where: { ...mine, at: today } })) >= PER_DAY) return `The AI makes at most ${PER_DAY} calls a day from one number`;
  return null;
}
export const orderCall = (tx: Tx, chat: AgentChat, goal: string) => tx.call.create({ data: { companyId: chat.companyId, clientId: chat.clientId, userId: chat.userId, direction: "OUT", channel: "WHATSAPP", byAi: true, outcome: "MISSED", state: "WAITING", goal } });

/** Ends a call that was only ordered; a running one is ended by the WhatsApp server. */
export async function stopCall(tx: Tx, where: Prisma.CallWhereInput) {
  await tx.call.updateMany({ where: { ...where, state: "WAITING" }, data: { state: "DONE", summary: "Cancelled before it rang" } });
  await tx.call.updateMany({ where: { ...where, state: { in: ["RINGING", "TALKING"] } }, data: { state: "STOPPING" } });
}
