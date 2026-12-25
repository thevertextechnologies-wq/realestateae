/**
 * Links phones to the CRM. Start it with `npm run whatsapp` on a computer that is always on; only one may run.
 * It takes no connections from outside: the CRM and this server meet in the database.
 */
import { appendFileSync, existsSync, statSync, truncateSync } from "node:fs";
import { randomUUID } from "node:crypto";
import type { OldChat } from "../src/server/whatsapp/inbox";
import type { Contact, WAMessage, WASocket, SignalDataTypeMap, AuthenticationState, BaileysEventMap, WACallEvent } from "baileys";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");
const LOG = "whatsapp-server.log";
try { if (statSync(LOG).size > 5_000_000) truncateSync(LOG); } catch { /* No log yet. */ }
/** Only ids and states: never a number, a name or a message. */
const say = (event: string, data: object = {}) => {
  const line = JSON.stringify({ at: new Date().toISOString(), log: "whatsapp", event, ...data });
  console.log(line);
  try { appendFileSync(LOG, `${line}\n`); } catch { /* The log must never stop the server. */ }
};
const reason = (e: unknown) => (e instanceof Error ? e.name : "error");
const noNumbers = (text: string) => text.slice(0, 200).replace(/\d{5,}/g, "#");
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

async function main() {
  if ((process.env.WHATSAPP_SECRET ?? "").length < 32) throw new Error("Set WHATSAPP_SECRET in .env.local (at least 32 random characters)");
  const { default: makeWASocket, BufferJSON, DisconnectReason, initAuthCreds, makeCacheableSignalKeyStore, proto, generateMessageIDV2, normalizeMessageContent, downloadMediaMessage, isLidUser, isPnUser, jidDecode } = await import("baileys");
  const { default: pino } = await import("pino");
  const { default: QRCode } = await import("qrcode");
  const { db } = await import("../src/server/db");
  const { answerClient, speakMessage, unanswered } = await import("../src/server/answer");
  const { forgetKeys, readKeys, writeKeys } = await import("../src/server/whatsapp/keys");
  const { HISTORY, isKnown, saveAnsweredCall, saveArrived, saveDelivery, saveHistory, saveMissedCall, saveNames, hasUnnamed } = await import("../src/server/whatsapp/inbox");
  const { claim, nextMessages, releaseStuck, setDelivery } = await import("../src/server/whatsapp/outbox");
  const { dropLease, holdLease, linked, setLink, unlinked } = await import("../src/server/whatsapp/link");
  const { dueFollowUp, enrol, runFollowUp } = await import("../src/server/follow-up");
  const { contentOf, opusSeconds } = await import("../src/server/whatsapp/content");
  const { callDesk } = await import("../src/server/whatsapp/calls");
  const voip = await import("baileys-voip"), desk = callDesk(voip, say);
  /** The library's own warnings, without the details, which hold numbers. */
  const logger = pino({ level: "warn" }, { write: (line: string) => { const { level, msg = "", err } = JSON.parse(line) as { level: number; msg?: string; err?: { type?: string; message?: string } }; say("library", { level, msg: noNumbers(msg), ...(err ? { problem: noNumbers(`${err.type}: ${err.message}`) } : {}) }); } });

  type Session = { userId: string; sock: WASocket | null; open: boolean; ended: boolean; tries: number; since: number; sending: boolean; calls: Map<string, { phone: string; accepted?: number }>; onWhatsApp: Set<string> };
  const sessions = new Map<string, Session>();
  const instance = randomUUID(), caughtUp = new Set<string>();

  /** The login, read from and written to the encrypted table. */
  async function loadAuth(userId: string, ended: () => boolean): Promise<AuthenticationState & { save: () => Promise<void> }> {
    const pack = (v: unknown) => JSON.stringify(v, BufferJSON.replacer), unpack = (v: string) => JSON.parse(v, BufferJSON.reviver);
    const saved = (await readKeys(userId, ["creds"])).get("creds");
    // Leftovers of an older link would only confuse a new one.
    if (!saved) await forgetKeys(userId);
    const creds = saved ? unpack(saved) : initAuthCreds();
    return {
      creds,
      keys: makeCacheableSignalKeyStore({
        get: async <T extends keyof SignalDataTypeMap>(type: T, ids: string[]) => {
          const rows = await readKeys(userId, ids.map((id) => `${type}:${id}`)), out: { [id: string]: SignalDataTypeMap[T] } = {};
          for (const id of ids) {
            const text = rows.get(`${type}:${id}`);
            if (text !== undefined) { const value = unpack(text); out[id] = type === "app-state-sync-key" ? proto.Message.AppStateSyncKeyData.fromObject(value) as unknown as SignalDataTypeMap[T] : value; }
          }
          return out;
        },
        set: async (data) => ended() ? undefined : writeKeys(userId, Object.fromEntries(Object.entries(data).flatMap(([type, rows]) => Object.entries(rows ?? {}).map(([id, v]) => [`${type}:${id}`, v ? pack(v) : null])))),
      }, logger),
      save: () => writeKeys(userId, { creds: pack(creds) }),
    };
  }

  /** WhatsApp often hides the number behind an id of its own ("lid"). */
  async function phoneOf(s: Session, ...jids: (string | null | undefined)[]) {
    const number = jids.find((j) => j && isPnUser(j)) ?? await (async () => { const lid = jids.find((j) => j && isLidUser(j)); return lid ? s.sock?.signalRepository.lidMapping.getPNForLID(lid) : null; })();
    const user = number ? jidDecode(number)?.user : undefined;
    return user ? `+${user}` : null;
  }

  // ---------- From the phone ----------
  /** People often write three short messages. The AI answers once, after the last one. */
  const answers = new Map<string, ReturnType<typeof setTimeout>>();
  function answerSoon(chatId: string, messageId: string) {
    clearTimeout(answers.get(chatId));
    answers.set(chatId, setTimeout(() => { answers.delete(chatId); answerClient(chatId, messageId).catch((e) => say("answer failed", { problem: reason(e) })); }, 3000));
  }
  async function arrived(s: Session, m: WAMessage) {
    const { key } = m, at = new Date(Number(m.messageTimestamp ?? 0) * 1000);
    if (!key.id || !m.message || at.getTime() < s.since - 60_000) return;
    const phone = await phoneOf(s, key.remoteJid, key.remoteJidAlt);
    if (!phone) return;
    const found = contentOf(normalizeMessageContent(m.message));
    if (!found) return;
    let { body } = found, sound: { mime: string; data: Uint8Array<ArrayBuffer> } | undefined;
    if (found.voice && (await isKnown(s.userId, phone))) {
      if (found.voice.seconds > 300) body = "Voice message (longer than 5 minutes, listen to it on the phone)";
      else try { sound = { mime: found.voice.mime, data: new Uint8Array(await downloadMediaMessage(m, "buffer", {}, { logger, reuploadRequest: s.sock!.updateMediaMessage })) }; } catch { body = "Voice message (could not be loaded, listen to it on the phone)"; }
    }
    const saved = await saveArrived(s.userId, { phone, name: m.pushName ?? "", waId: key.id, fromMe: !!key.fromMe, body, sound, at });
    if (!saved) return;
    say(key.fromMe ? "sent from the phone" : "message", { user: s.userId, voice: !!sound });
    // After a long break, old questions are for a person.
    if (saved.answer && Date.now() - at.getTime() < 2 * 3_600_000) answerSoon(saved.chatId, saved.messageId);
  }
  /** `own`: from the phone's contact list, not the name people gave themselves. */
  async function named(s: Session, contacts: Partial<Contact>[], own: boolean) {
    const found = [];
    for (const c of contacts) {
      const name = own ? c.name : c.name || c.notify, phone = name ? await phoneOf(s, c.phoneNumber, c.id, c.lid) : null;
      if (name && phone) found.push({ phone, name, own });
    }
    const saved = s.ended ? 0 : await saveNames(s.userId, found);
    if (saved) say("names", { user: s.userId, saved });
  }
  /** The chats from before the phone was linked. WhatsApp sends them in parts, right after linking. */
  async function oldChats(s: Session, { chats, contacts, messages, lidPnMappings }: BaileysEventMap["messaging-history.set"]) {
    const number = new Map((lidPnMappings ?? []).map((x) => [x.lid, x.pn])), names = new Map<string, string>(), byChat = new Map<string, WAMessage[]>();
    for (const c of contacts) for (const jid of [c.id, c.lid, c.phoneNumber]) if (jid && (c.name || c.notify)) names.set(jid, (c.name || c.notify)!);
    for (const c of chats) if (c.id && c.name && !names.has(c.id)) names.set(c.id, c.name);
    const oldest = Date.now() / 1000 - HISTORY.days * 86_400;
    for (const m of messages) {
      const jid = m.key.remoteJid;
      if (jid && (isPnUser(jid) || isLidUser(jid)) && m.key.id && m.message && Number(m.messageTimestamp) > oldest) byChat.set(jid, [...(byChat.get(jid) ?? []), m]);
    }
    const time = (l: WAMessage[]) => Math.max(...l.map((m) => Number(m.messageTimestamp)));
    const old: OldChat[] = [];
    for (const [jid, list] of [...byChat].sort((a, b) => time(b[1]) - time(a[1])).slice(0, HISTORY.chats)) {
      const phone = await phoneOf(s, jid, number.get(jid), list[0].key.remoteJidAlt);
      if (!phone) continue;
      const rows = list.flatMap((m) => {
        const found = contentOf(normalizeMessageContent(m.message));
        return found ? [{ waId: m.key.id!, fromMe: !!m.key.fromMe, body: found.voice ? "Voice message (from before, listen to it on the phone)" : found.body, at: new Date(Number(m.messageTimestamp) * 1000) }] : [];
      });
      const name = names.get(jid) ?? names.get(`${phone.slice(1)}@s.whatsapp.net`) ?? list.find((m) => !m.key.fromMe && m.pushName)?.pushName ?? "";
      old.push({ phone, name, messages: rows });
    }
    if (!s.ended) say("old chats", { user: s.userId, received: messages.length, found: byChat.size, saved: await saveHistory(s.userId, old) });
    await named(s, contacts, false);
  }
  async function called(s: Session, c: WACallEvent) {
    if (c.isGroup) return;
    const phone = await phoneOf(s, c.callerPn, c.from, c.chatId), known = s.calls.get(c.id);
    if (c.status === "offer") { if (phone) s.calls.set(c.id, { phone }); return; }
    if (c.status === "accept") { if (known) known.accepted = Date.now(); return; }
    if (c.status !== "timeout" && c.status !== "reject" && c.status !== "terminate") return;
    if (!known) return;
    s.calls.delete(c.id);
    if (known.accepted) return saveAnsweredCall(s.userId, known.phone, Math.round((Date.now() - known.accepted) / 1000), new Date(known.accepted));
    say("missed call", { user: s.userId });
    const said = await saveMissedCall(s.userId, known.phone, Date.now() - c.date.getTime() < 30 * 60_000);
    if (said) await speakMessage(said);
  }

  /** Live calls of the AI. Without them, a missed call still gets a voice message. */
  function setUpCalls(s: Session) {
    try { desk.attach({ userId: s.userId, manager: voip.createCallManager(s.sock!), phoneOf: (...jids) => phoneOf(s, ...jids), taken: (id) => { s.calls.delete(id); } }, (id) => { speakMessage(id).catch((e) => say("voice failed", { problem: reason(e) })); }); }
    catch (e) { say("no live calls", { user: s.userId, problem: reason(e) }); }
  }

  // ---------- To the phone ----------
  async function send(s: Session, m: Awaited<ReturnType<typeof nextMessages>>[number]) {
    const { sock } = s, phone = m.chat.client.phone.slice(1), jid = `${phone}@s.whatsapp.net`;
    if (!sock || !s.open) return;
    const waId = m.waId ?? generateMessageIDV2(sock.user?.id);
    if (!(await claim(m.id, waId))) return;
    try {
      if (!s.onWhatsApp.has(phone)) {
        const [check] = (await sock.onWhatsApp(jid)) ?? [];
        if (!check?.exists) { await setDelivery(m.id, "FAILED"); return say("not on WhatsApp", { user: s.userId }); }
        s.onWhatsApp.add(phone);
      }
      // Like a person: first "typing", then the message.
      await sock.sendPresenceUpdate(m.voice ? "recording" : "composing", jid).catch(() => {});
      await pause(700 + Math.min(2000, m.body.length * 10) + Math.random() * 500);
      await sock.sendMessage(jid, m.voice ? { audio: Buffer.from(m.voice.data), mimetype: m.voice.mime, ptt: true, seconds: opusSeconds(m.voice.data) } : { text: m.body }, { messageId: waId });
      await setDelivery(m.id, "SENT");
      say("sent", { user: s.userId, voice: !!m.voice });
    } catch (e) {
      // Without a connection it waits; the same id is used again, so it cannot arrive twice.
      await setDelivery(m.id, s.open ? "FAILED" : "PENDING");
      say("not sent", { user: s.userId, problem: reason(e) });
    }
  }
  async function sendWaiting() {
    const ready = [...sessions.values()].filter((s) => s.open && !s.sending);
    const waiting = await nextMessages(ready.map((s) => s.userId));
    for (const s of ready) {
      const mine = waiting.filter((m) => m.chat.userId === s.userId);
      if (!mine.length) continue;
      s.sending = true;
      void (async () => { for (const m of mine) await send(s, m); })().catch((e) => say("sending failed", { problem: reason(e) })).finally(() => { s.sending = false; });
    }
  }

  // ---------- Follow-ups ----------
  let following = false, lastEnrol = 0, lastFollow = 0;
  /** One after another, for everyone whose phone is connected or who is in test mode. */
  async function follow() {
    const people = (await db.user.findMany({ where: { active: true, whatsappNumber: { not: null }, aiMode: { not: "OFF" } }, select: { id: true, whatsappLive: true } })).filter((p) => !p.whatsappLive || sessions.get(p.id)?.open);
    const looking = Date.now() - lastEnrol > 60_000;
    if (looking) lastEnrol = Date.now();
    for (const { id } of people) {
      if (closing) return;
      const s = sessions.get(id);
      if (looking && s?.open) for (const m of await unanswered(id, new Date(s.since), false)) if (!answers.has(m.chatId)) { say("going on", { user: id }); answerSoon(m.chatId, m.messageId); }
      if (looking) { const started = await enrol(id); if (started) say("follow-ups started", { user: id, started }); }
      const due = await dueFollowUp(id);
      if (due) { await runFollowUp(due.id); say("follow-up", { user: id, id: due.id }); }
    }
  }
  function followInBackground() {
    if (following || Date.now() - lastFollow < 15_000) return;
    following = true;
    follow().catch((e) => say("follow-ups failed", { problem: reason(e) })).finally(() => { following = false; lastFollow = Date.now(); });
  }

  // ---------- One phone ----------
  async function start(userId: string, tries = 0) {
    const user = await db.user.findUnique({ where: { id: userId } });
    if (!user?.active) return;
    const s: Session = { userId, sock: null, open: false, ended: false, tries, since: (user.whatsappLive ? user.whatsappConnectedAt : null)?.getTime() ?? Date.now(), sending: false, calls: new Map(), onWhatsApp: new Set() };
    sessions.set(userId, s);
    let auth: Awaited<ReturnType<typeof loadAuth>>;
    try { auth = await loadAuth(userId, () => s.ended); } catch (e) {
      say("login unreadable", { user: userId, problem: reason(e) });
      sessions.delete(userId);
      return void (await unlinked(userId, "The saved login could not be read. Please scan the QR code again."));
    }
    if (s.ended) return;
    const personal = (jid: string) => isPnUser(jid) || isLidUser(jid);
    const sock = makeWASocket({
      auth, logger, markOnlineOnConnect: false, syncFullHistory: false,
      // Not the whole history. Without any of it, WhatsApp links are unstable.
      shouldSyncHistoryMessage: ({ syncType }) => syncType !== proto.HistorySync.HistorySyncType.FULL,
      // Groups, status and channels are none of the CRM's business.
      shouldIgnoreJid: (jid) => !personal(jid),
      getMessage: async (key) => { const m = key.id ? await db.message.findFirst({ where: { waId: key.id, chat: { userId } } }) : null; return m ? { conversation: m.body } : undefined; },
    });
    s.sock = sock;
    /** One after another: the second message must not be saved before the first. */
    let queue = Promise.resolve();
    const inOrder = (work: () => Promise<unknown>) => { queue = queue.then(async () => { if (!s.ended) await work(); }).catch((e) => say("not saved", { user: userId, problem: reason(e) })); };
    let saving = Promise.resolve();
    sock.ev.on("creds.update", () => { saving = saving.then(() => (s.ended ? undefined : auth.save())).catch((e) => say("login not saved", { user: userId, problem: reason(e) })); });
    /** Apart from the queue, so new messages do not wait for hundreds of old ones. */
    let past = Promise.resolve();
    sock.ev.on("messaging-history.set", (h) => { past = past.then(() => oldChats(s, h)).catch((e) => say("old chats not saved", { user: userId, problem: reason(e) })); });
    sock.ev.on("contacts.upsert", (c) => { past = past.then(() => named(s, c, true)).catch((e) => say("names not saved", { user: userId, problem: reason(e) })); });
    sock.ev.on("messages.upsert", ({ messages }) => { for (const m of messages) if (m.key.remoteJid && personal(m.key.remoteJid)) inOrder(() => arrived(s, m)); });
    sock.ev.on("messages.update", (updates) => {
      for (const { key, update } of updates) if (key.fromMe && key.id && update.status != null) {
        const news = ({ 0: "FAILED", 2: "SENT", 3: "DELIVERED", 4: "READ", 5: "READ" } as const)[update.status as 0 | 2 | 3 | 4 | 5], id = key.id;
        if (news) inOrder(() => saveDelivery(userId, id, news));
      }
    });
    sock.ev.on("call", (calls) => { for (const c of calls) inOrder(() => called(s, c)); });
    sock.ev.on("connection.update", async ({ connection, qr, lastDisconnect }) => {
      if (s.ended) return;
      try {
        if (qr) await setLink(userId, "SCAN", { qr: await QRCode.toDataURL(qr, { margin: 1, width: 320 }) });
        if (connection === "open") {
          const problem = await linked(userId, jidDecode(sock.user?.id)?.user ?? "");
          if (problem) { say("refused", { user: userId }); return void (await stop(s, true, problem)); }
          await releaseStuck(userId);
          s.open = true; s.tries = 0;
          say("linked", { user: userId });
          setUpCalls(s);
          // Once: what was left without an answer when the server stopped.
          if (!caughtUp.has(userId)) {
            caughtUp.add(userId);
            for (const m of await unanswered(userId, new Date(s.since))) if (!answers.has(m.chatId)) { say("answering late", { user: userId }); answerSoon(m.chatId, m.messageId); }
          }
          // Asks for the contact list once more. Right after linking it comes by itself.
          if (auth.creds.accountSyncCounter && (await hasUnnamed(userId))) {
            await auth.keys.set({ "app-state-sync-version": { critical_unblock_low: null } });
            void sock.resyncAppState(["critical_unblock_low"], true).catch((e) => say("no contact list", { user: userId, problem: reason(e) }));
          }
        }
        if (connection === "close") {
          s.open = false; s.ended = true;
          sessions.delete(userId);
          await desk.detach(userId);
          await saving;
          const code = (lastDisconnect?.error as { output?: { statusCode?: number } } | undefined)?.output?.statusCode;
          say("closed", { user: userId, code, why: lastDisconnect?.error?.message?.slice(0, 120) });
          if (code === DisconnectReason.loggedOut) return void (await unlinked(userId, "The phone ended the link. Scan the QR code to link it again."));
          if (code === DisconnectReason.forbidden) return void (await unlinked(userId, "WhatsApp refused this number. Check WhatsApp on the phone: the number may be blocked."));
          if (!auth.creds.me) { await forgetKeys(userId); return void (await setLink(userId, "OFF", { problem: "The QR code was not scanned in time. Please try again." })); }
          // Right after scanning, WhatsApp always asks for one new start.
          if (code !== DisconnectReason.restartRequired) await setLink(userId, "RECONNECTING");
          const wait = code === DisconnectReason.restartRequired ? 0 : Math.min(5 * 60_000, 2000 * 2 ** s.tries);
          setTimeout(() => { if (!closing && !sessions.has(userId)) startSafely(userId, s.tries + 1); }, wait);
        }
      } catch (e) { say("link failed", { user: userId, problem: reason(e) }); }
    });
  }
  const startSafely = (userId: string, tries = 0) => { start(userId, tries).catch((e) => { sessions.delete(userId); say("start failed", { user: userId, problem: reason(e) }); }); };
  /** Ends the link. With `forget`, the phone also removes this device and the login is deleted. */
  async function stop(s: Session, forget: boolean, problem = "") {
    s.ended = true; s.open = false;
    sessions.delete(s.userId);
    await desk.detach(s.userId);
    if (forget) { await Promise.race([s.sock?.logout().catch(() => {}), pause(8000)]); await unlinked(s.userId, problem); }
    else await s.sock?.end(undefined);
  }

  // ---------- The loop ----------
  let closing = false;
  const close = async () => {
    if (closing) return;
    closing = true;
    say("stopping");
    await Promise.race([Promise.all([...sessions.values()].map((s) => stop(s, false).catch(() => {}))), pause(5000)]);
    await dropLease(instance).catch(() => {});
    process.exit(0);
  };
  process.on("SIGINT", close); process.on("SIGTERM", close);
  process.on("unhandledRejection", (e) => say("unexpected", { problem: reason(e) }));

  for (let told = false; !(await holdLease(instance)); told = true) {
    if (!told) say("waiting: another WhatsApp server is running, this one takes over when it stops");
    if (closing) return;
    await pause(5000);
  }
  say("ready");
  await desk.clean();
  const wantedAtStart = await db.whatsAppLink.findMany({ where: { status: { in: ["CONNECTED", "RECONNECTING", "SCAN"] } } });
  for (const l of wantedAtStart) startSafely(l.userId);
  let lease = Date.now();
  while (!closing) {
    try {
      if (Date.now() - lease > 10_000) {
        if (!(await holdLease(instance))) { say("another server took over"); break; }
        lease = Date.now();
      }
      for (const l of await db.whatsAppLink.findMany({ where: { status: { in: ["WAITING", "STOPPING"] } } })) {
        const s = sessions.get(l.userId);
        if (l.status === "STOPPING") {
          if (s) await stop(s, true);
          else if ((await readKeys(l.userId, ["creds"]).catch(() => new Map())).size) {
            // Linked but not connected right now, so the phone cannot be told.
            await unlinked(l.userId, "Also remove this device on the phone, under Linked devices.");
          } else await unlinked(l.userId);
        } else if (!s) { await setLink(l.userId, "SCAN"); startSafely(l.userId); }
      }
      await sendWaiting();
      await desk.work();
      followInBackground();
    } catch (e) { say("loop", { problem: reason(e) }); await pause(5000); }
    await pause(2000);
  }
  await close();
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
