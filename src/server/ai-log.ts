/** Everything the AI does is written down here: each question, model call, tool, rule and voice step. */
import type { AiKind, AiStatus, AiStepType, Prisma, User } from "@/generated/prisma/client";
import type { AiLog, AiRunDetails } from "@/lib/types";
import { db } from "./db";
import { refuse } from "./errors";
import { isManager } from "./state";

const KEEP_DAYS = 90;
/** A run that never ended (the server stopped) is shown as failed after this time. */
const STUCK_MS = 5 * 60_000;
type Step = { type: AiStepType; name: string; input?: unknown; output?: unknown; ok?: boolean; ms?: number; tokensIn?: number; tokensOut?: number };
const json = (v: unknown) => (v === undefined || v === null ? undefined : (JSON.parse(JSON.stringify(v)) as Prisma.InputJsonValue));
/** Server console: one JSON line per event, without anything a client wrote. */
const line = (event: string, data: object) => console.log(JSON.stringify({ log: "ai", event, ...data }));
/** The log must never stop an answer. */
const quietly = async (work: Promise<unknown>) => { try { await work; } catch (e) { console.error("[ai-log]", e instanceof Error ? e.message : e); } };

export type Run = Awaited<ReturnType<typeof startRun>>;
export async function startRun(chat: { id: string; companyId: string; userId: string; clientId: string }, kind: AiKind, question: string) {
  const old = new Date(Date.now() - KEEP_DAYS * 86_400_000);
  await quietly(Promise.all([
    db.aiRun.deleteMany({ where: { companyId: chat.companyId, at: { lt: old } } }),
    db.voiceNote.deleteMany({ where: { createdAt: { lt: old }, message: { chat: { companyId: chat.companyId } } } }),
  ]));
  const { id } = await db.aiRun.create({ data: { companyId: chat.companyId, userId: chat.userId, clientId: chat.clientId, chatId: chat.id, kind, question } });
  const began = Date.now(), total = { modelCalls: 0, toolCalls: 0, tokensIn: 0, tokensOut: 0 };
  let position = 0, model = "";
  line("start", { run: id, kind });
  return {
    id,
    async step({ input, output, ok = true, ms = 0, tokensIn = 0, tokensOut = 0, ...s }: Step) {
      if (s.type === "MODEL") { total.modelCalls++; if (ok) model = s.name; }
      if (s.type === "TOOL") total.toolCalls++;
      total.tokensIn += tokensIn; total.tokensOut += tokensOut;
      line("step", { run: id, position, type: s.type, name: s.name, ok, ms, tokensIn, tokensOut });
      await quietly(db.aiStep.create({ data: { ...s, runId: id, position: position++, input: json(input), output: json(output), ok, ms, tokensIn, tokensOut } }));
    },
    setQuestion: (text: string) => quietly(db.aiRun.update({ where: { id }, data: { question: text } })),
    async end(status: Exclude<AiStatus, "RUNNING">, more: { reply?: string; reason?: string } = {}) {
      const ms = Date.now() - began;
      line("end", { run: id, status, ms, model, ...total });
      await quietly(db.aiRun.update({ where: { id }, data: { status, ...more, ms, model, ...total } }));
    },
  };
}

const visible = (me: User) => (isManager(me) ? { companyId: me.companyId } : { companyId: me.companyId, userId: me.id });
const shape = (r: Prisma.AiRunGetPayload<{ include: { client: true; user: true } }>) => {
  const stuck = r.status === "RUNNING" && Date.now() - r.at.getTime() > STUCK_MS;
  return { id: r.id, kind: r.kind, status: stuck ? ("FAILED" as const) : r.status, client: r.client.name, person: r.user.name, chatId: r.chatId, question: r.question, reply: r.reply, reason: stuck ? "The server stopped before the AI was done" : r.reason, model: r.model, modelCalls: r.modelCalls, toolCalls: r.toolCalls, tokensIn: r.tokensIn, tokensOut: r.tokensOut, ms: r.ms, at: r.at.getTime() };
};
const PAGE = 50;
export async function loadAiLog(me: User, before?: number): Promise<AiLog> {
  const where = visible(me), today = { ...where, at: { gte: new Date(Date.now() - 86_400_000) } };
  const [rows, byStatus, sums] = await Promise.all([
    db.aiRun.findMany({ where: before ? { ...where, at: { lt: new Date(before) } } : where, orderBy: { at: "desc" }, take: PAGE + 1, include: { client: true, user: true } }),
    db.aiRun.groupBy({ by: ["status"], where: today, _count: true }),
    db.aiRun.aggregate({ where: today, _sum: { modelCalls: true }, _avg: { ms: true } }),
  ]);
  const count = (...s: AiStatus[]) => byStatus.filter((x) => s.includes(x.status)).reduce((n, x) => n + x._count, 0);
  return { runs: rows.slice(0, PAGE).map(shape), more: rows.length > PAGE, day: { total: byStatus.reduce((n, x) => n + x._count, 0), answered: count("ANSWERED", "DRAFTED"), handedOver: count("HANDED_OVER"), failed: count("FAILED"), modelCalls: sums._sum.modelCalls ?? 0, averageMs: Math.round(sums._avg.ms ?? 0) } };
}
export async function loadAiRun(me: User, id: string): Promise<AiRunDetails> {
  const row = await db.aiRun.findFirst({ where: { id, ...visible(me) }, include: { client: true, user: true, steps: { orderBy: { position: "asc" } } } });
  if (!row) return refuse("This entry was not found", 404);
  return { ...shape(row), steps: row.steps.map((s) => ({ id: s.id, type: s.type, name: s.name, input: s.input, output: s.output, ok: s.ok, ms: s.ms, tokensIn: s.tokensIn, tokensOut: s.tokensOut, at: s.at.getTime() })) };
}
