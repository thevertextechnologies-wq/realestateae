/** What the client or the agent does decides whether a follow-up goes on. */
import type { Pipeline } from "@/generated/prisma/client";
import { insideHours, waitOf } from "@/lib/pipeline";
import type { PipelineStep } from "@/lib/types";
import type { Tx } from "./db";

export const stepsOf = (p: Pipeline) => p.steps as PipelineStep[];
export const nextTime = (p: Pipeline, step: number, from = Date.now()) => new Date(insideHours(from + (stepsOf(p)[step] ? waitOf(stepsOf(p)[step]) : 0), p));

const STOP = new Set(["stop", "stop it", "unsubscribe", "stop messaging me", "stop messaging", "stop texting me", "do not message me", "dont message me", "do not contact me", "dont contact me", "remove me", "توقف", "الغاء", "إلغاء", "لا ترسل", "لا تراسلني", "band karo", "message mat karo", "msg mat karo", "message na karein", "بند کرو", "میسج نہ کریں", "बंद करो", "मैसेज मत करो", "стоп", "не пишите мне", "arrêtez", "停止"]);
/** Only a message that says nothing else, so "the bus stop" does not count. */
export const saysStop = (text: string) => STOP.has(text.toLowerCase().replace(/['’]/g, "").replace(/[^\p{L}\p{M}]+/gu, " ").replace(/\b(please|pls)\b/g, "").replace(/\s+/g, " ").trim());

/** The client wrote or called: whoever answers now, the automatic messages are over. */
export async function clientAnswered(tx: Tx, clientId: string, body = "") {
  await tx.followUp.updateMany({ where: { clientId, status: "ACTIVE" }, data: { status: "REPLIED", reason: "The client answered" } });
  if (saysStop(body)) await tx.client.update({ where: { id: clientId }, data: { noFollowUps: true } });
}
/** The agent wrote: the client first gets time to answer that. */
export async function personWrote(tx: Tx, userId: string, clientId: string) {
  for (const f of await tx.followUp.findMany({ where: { userId, clientId, status: "ACTIVE" }, include: { pipeline: true } })) {
    const next = nextTime(f.pipeline, f.step);
    if (next > f.nextAt) await tx.followUp.update({ where: { id: f.id }, data: { nextAt: next } });
  }
}
