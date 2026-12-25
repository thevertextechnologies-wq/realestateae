/** Live calls on linked phones: the AI picks up when the agent does not, and places the calls that were ordered. */
import { PassThrough } from "node:stream";
import type { Call as VoipCall, CallManager, IncomingCall } from "baileys-voip";
import { sendsAlone } from "../answer";
import { db } from "../db";
import { liveTools, prepareCall, talk, type Line, type Ready } from "../live-call";
import { voiceReady } from "../voice";
import { agentId, callAgent } from "../voice-agent";
import { callChat, saveMissedCall } from "./inbox";

type Voip = typeof import("baileys-voip");
type Say = (event: string, data?: object) => void;
/** Each call needs its own voice conversation, and the free plan allows few at once. */
const AT_ONCE = 2, RING = 45_000, OLD = 10 * 60_000;
const why = (e: unknown) => (e instanceof Error ? e.message.replace(/\d{5,}/g, "#").slice(0, 200) : "error");
const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

/** Waits until the other side is on the line. Fails when the call ends or nobody comes. */
function connected(voip: Pick<Voip, "CallStatus">, call: VoipCall, ms: number) {
  return new Promise<void>((done, fail) => {
    const { Active, Ended } = voip.CallStatus;
    const late = setTimeout(() => fail(new Error("Nobody answered")), ms);
    const look = () => { if (call.status === Active) { clearTimeout(late); done(); } else if (call.status === Ended) { clearTimeout(late); fail(new Error("The call ended")); } };
    call.on("stateChange", look);
    look();
  });
}
/** A WhatsApp call as a simple line. */
export function lineOf(voip: Pick<Voip, "createAudioPlayer" | "createAudioResource" | "StreamType" | "CallStatus">, call: VoipCall): Line {
  const FRAME = 1920, player = voip.createAudioPlayer();
  let out = new PassThrough({ highWaterMark: 1 << 24 }), size = 0, until = 0, pad: ReturnType<typeof setTimeout> | undefined;
  const start = () => { out = new PassThrough({ highWaterMark: 1 << 24 }); size = 0; player.play(voip.createAudioResource(out, { inputType: voip.StreamType.Raw })); };
  player.on("error", () => {});
  start();
  call.subscribe(player);
  return {
    onSound: (hear) => void call.receiver.subscribe().on("data", hear),
    play(pcm) {
      out.write(pcm); size += pcm.length;
      until = Math.max(until, Date.now()) + pcm.length / 32;
      clearTimeout(pad);
      // Only whole frames are played, so the end of a sentence is filled up with silence.
      pad = setTimeout(() => { const rest = size % FRAME; if (rest) { out.write(Buffer.alloc(FRAME - rest)); size += FRAME - rest; } }, 250);
    },
    clear() { clearTimeout(pad); until = 0; start(); },
    idle: () => Date.now() > until + 400,
    hangUp: async () => { clearTimeout(pad); player.stop(); await call.hangup(); },
    ended: new Promise((done) => { if (call.status === voip.CallStatus.Ended) done(); else call.once("ended", () => done()); }),
  };
}

export type Phone = { userId: string; manager: CallManager; phoneOf: (...jids: (string | undefined)[]) => Promise<string | null>; /** The AI took this call, so it is not a missed one. */ taken: (id: string) => void };
export function callDesk(voip: Voip, say: Say) {
  const phones = new Map<string, Phone>(), busy = new Set<string>(), live = new Map<string, () => Promise<void>>();
  const done = (id: string, summary: string) => db.call.updateMany({ where: { id, state: { not: "DONE" } }, data: { state: "DONE", summary } });

  /** Puts the AI on an open line. False when it never spoke. */
  async function converse(p: Phone, id: string, ready: Ready, call: VoipCall) {
    const line = lineOf(voip, call);
    live.set(id, () => line.hangUp());
    await db.call.updateMany({ where: { id, state: { in: ["RINGING"] } }, data: { state: "TALKING", at: new Date() } });
    say("AI talks", { user: p.userId });
    const { spoke } = await talk(id, ready, line);
    say("AI call over", { user: p.userId, spoke, media: { got: call.stats().audioFramesDelivered, lost: call.stats().audioFramesConcealed } });
    return spoke;
  }

  async function incoming(p: Phone, offer: IncomingCall) {
    if (offer.isGroup || busy.has(p.userId) || busy.size >= AT_ONCE || !voiceReady()) return;
    const began = Date.now(), number = await p.phoneOf(offer.callerPn, offer.caller, offer.from);
    const found = number ? await callChat(p.userId, number) : null;
    if (!number || !found || !found.user.aiLive || !sendsAlone(found) || !p.manager.ringing.has(offer.id)) return;
    busy.add(p.userId);
    let id = "", call: VoipCall | undefined;
    try {
      const ready = await prepareCall(found.id, "IN");
      // The agent goes first.
      while (Date.now() - began < found.user.aiRingSeconds * 1000 && p.manager.ringing.has(offer.id)) await wait(200);
      if (!p.manager.ringing.has(offer.id)) return;
      p.taken(offer.id);
      say("AI picks up", { user: p.userId });
      call = await offer.accept();
      call.on("error", (e: Error) => say("call problem", { user: p.userId, problem: why(e) }));
      await connected(voip, call, 25_000);
      id = (await db.call.create({ data: { companyId: found.companyId, clientId: found.clientId, userId: p.userId, direction: "IN", channel: "WHATSAPP", byAi: true, outcome: "MISSED", state: "RINGING" } })).id;
      if (await converse(p, id, ready, call)) return;
    } catch (e) {
      say("AI could not take the call", { user: p.userId, problem: why(e) });
      await call?.hangup().catch(() => {});
      // It still rings on the phone, and becomes a missed call by itself.
      if (!call) return;
    } finally { busy.delete(p.userId); live.delete(id); }
    if (id) await db.call.deleteMany({ where: { id } });
    return (await saveMissedCall(p.userId, number, true)) ?? undefined;
  }

  async function outgoing(p: Phone, order: { id: string; goal: string; userId: string; clientId: string; client: { phone: string } }) {
    let call: VoipCall | undefined;
    try {
      const chat = await callChat(p.userId, order.client.phone);
      if (!chat) return void (await done(order.id, "The client is no longer in the CRM"));
      say("AI call ordered", { user: p.userId });
      const ready = await prepareCall(chat.id, "OUT", order.goal);
      if (!(await db.call.updateMany({ where: { id: order.id, state: "WAITING" }, data: { state: "RINGING", at: new Date() } })).count) return;
      say("AI calls", { user: p.userId });
      call = await p.manager.place(`${order.client.phone.slice(1)}@s.whatsapp.net`);
      call.on("error", (e: Error) => say("call problem", { user: p.userId, problem: why(e) }));
      live.set(order.id, () => call!.hangup());
      await connected(voip, call, RING);
      if (!(await converse(p, order.id, ready, call))) await done(order.id, "The voice did not work, so the AI hung up");
    } catch (e) {
      const end = call?.state.endReason, ringing = !!call;
      await call?.hangup().catch(() => {});
      say("AI call not answered", { user: p.userId, ringing, end, ...(ringing ? {} : { problem: why(e) }) });
      const stopped = (await db.call.findUnique({ where: { id: order.id } }))?.state === "STOPPING";
      await done(order.id, stopped ? "You ended it before they answered" : !ringing ? `The call could not be placed: ${why(e)}` : end?.by === "peer" ? "The client declined or was busy" : "No answer");
    } finally { live.delete(order.id); }
  }

  return {
    busy: () => busy.size,
    /** `missed` gets the message that still needs its sound. */
    attach(p: Phone, missed: (messageId: string) => void) {
      phones.set(p.userId, p);
      // The first call must not wait for the voice.
      if (voiceReady()) agentId(callAgent(liveTools)).then(() => say("voice ready"), (e) => say("no voice", { problem: why(e) }));
      p.manager.on("error", (e: Error) => say("call problem", { user: p.userId, problem: why(e) }));
      p.manager.on("incoming", (offer: IncomingCall) => { incoming(p, offer).then((id) => { if (id) missed(id); }).catch((e) => say("call failed", { user: p.userId, problem: why(e) })); });
    },
    has: (userId: string) => phones.has(userId),
    async detach(userId: string) { const p = phones.get(userId); phones.delete(userId); await p?.manager.destroy().catch(() => {}); },
    /** What a stopped server left behind. */
    clean: () => db.call.updateMany({ where: { state: { in: ["RINGING", "TALKING", "STOPPING"] } }, data: { state: "DONE", summary: "The WhatsApp server stopped during this call" } }),
    async work() {
      const open = await db.call.findMany({ where: { state: { in: ["WAITING", "STOPPING"] } }, orderBy: { at: "asc" }, include: { client: true, user: true } });
      for (const c of open) {
        if (c.state === "STOPPING") { const end = live.get(c.id); if (end) await end().catch(() => {}); else await done(c.id, "Ended"); continue; }
        if (Date.now() - c.at.getTime() > OLD) { await done(c.id, "Not placed: your phone was not connected in time"); continue; }
        if (c.client.noFollowUps || !c.user.aiLive || !c.user.whatsappLive) { await done(c.id, "Not placed: calls were turned off"); continue; }
        const p = phones.get(c.userId);
        if (!p || busy.has(c.userId) || busy.size >= AT_ONCE) continue;
        busy.add(c.userId);
        void outgoing(p, c).catch((e) => say("call failed", { user: c.userId, problem: why(e) })).finally(() => busy.delete(c.userId));
      }
    },
    async stop() { await Promise.all([...live.values()].map((end) => end().catch(() => {}))); await Promise.all([...phones.keys()].map((id) => this.detach(id))); },
  };
}
