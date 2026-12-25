"use client";
/** The browser's copy of what this person may see. The API decides everything; see src/server/actions.ts. */
import { useEffect, useState, useSyncExternalStore } from "react";
import { canOpen, seesAllRecords } from "./config";
import type { Position } from "./place";
import type { AiMode, Assistant, BoardCard, Call, Chat, Client, ClientKind, Company, Database, DealStage, Lead, LeadStage, Listing, Message, Office, Pipeline, Source, Task, TaskStatus, Ticket, TicketStatus, User, ViewingStatus } from "./types";

type Snapshot = { data: Database | null; error: string };
let snap: Snapshot = { data: null, error: "" };
const empty: Snapshot = snap;
const listeners = new Set<() => void>();
const set = (next: Snapshot) => { snap = next; listeners.forEach((fn) => fn()); };

/** A full page load, so nothing of the previous person stays in memory. */
export const openFresh = (path: string) => window.location.assign(path);

export async function request<T>(path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api/${path}`, body === undefined ? { cache: "no-store" } : { method: "POST", headers: { "content-type": body instanceof Blob ? body.type : "application/json" }, body: body instanceof Blob ? body : JSON.stringify(body) });
  } catch { throw new Error("No connection. Check your internet and try again."); }
  const data = (await res.json().catch(() => null)) as (T & { error?: string; code?: string }) | null;
  if (res.ok && data) return data;
  if (data?.code === "SIGN_IN") openFresh("/login");
  if (data?.code === "CHANGE_PASSWORD") openFresh("/password");
  throw new Error(data?.error ?? "Something went wrong. Please try again.");
}

// Reads that started before a change was saved are thrown away, so old data never comes back on screen.
let changes = 0, running = 0;
export async function refresh() {
  if (running) return;
  const before = changes;
  try {
    const data = await request<Database>("state");
    if (before === changes && !running) set({ data, error: "" });
  } catch (e) {
    if (!snap.data) set({ data: null, error: e instanceof Error ? e.message : "" });
  }
}
async function call(name: string, input: object, guess?: (d: Database) => Database): Promise<string | null> {
  changes++; running++;
  if (guess && snap.data) set({ ...snap, data: guess(snap.data) });
  try {
    const { result, state } = await request<{ result: string | null; state: Database }>(`actions/${name}`, input);
    changes++; running--;
    // With several changes on the way, the last answer has everything.
    if (!running) set({ data: state, error: "" });
    return result;
  } catch (e) {
    changes++; running--;
    void refresh();
    throw e;
  }
}

let timer: ReturnType<typeof setInterval> | undefined;
const poll = () => { if (document.visibilityState === "visible") void refresh(); };
function subscribe(fn: () => void) {
  listeners.add(fn);
  if (!timer) { timer = setInterval(poll, 20_000); document.addEventListener("visibilitychange", poll); void refresh(); }
  return () => {
    listeners.delete(fn);
    if (!listeners.size) { clearInterval(timer); timer = undefined; document.removeEventListener("visibilitychange", poll); }
  };
}
/** Nothing while the page is prerendered, so nothing personal is in the static HTML. */
export const useSnapshot = () => useSyncExternalStore(subscribe, () => snap, () => empty);
export function useDb(): Database {
  const { data } = useSnapshot();
  if (!data) throw new Error("useDb is only for screens inside the shell");
  return data;
}
export const currentUser = (data: Database) => data.users.find((u) => u.id === data.currentUserId)!;

/** The clock, moving every 30 seconds. */
let clock = 0;
const subscribeClock = (fn: () => void) => {
  const tick = setInterval(() => { clock = Date.now(); fn(); }, 30_000);
  return () => clearInterval(tick);
};
export const useNow = () => useSyncExternalStore(subscribeClock, () => (clock ||= Date.now()), () => 0);

/**
 * `clients` are the ones this person works with, for lists and choices.
 * `everyone` also has clients of colleagues they once talked to, for names in old chats and calls.
 */
export function useVisible() {
  const data = useDb();
  const me = currentUser(data);
  const mine = canOpen(me.role, "/clients") ? (seesAllRecords(me) ? data.clients : data.clients.filter((c) => c.agentId === me.id)) : [];
  return { ...data, me, clients: mine, everyone: data.clients };
}

export const effectiveAiMode = (chat: Chat, owner: User): AiMode => chat.aiMode ?? owner.aiMode;

/** The messages of an open chat, refreshed every few seconds. */
export function useMessages(chat: Chat) {
  const [messages, setMessages] = useState<Message[] | null>(null);
  const [error, setError] = useState("");
  const lastId = chat.last?.id;
  useEffect(() => {
    let gone = false;
    const load = async () => {
      if (document.visibilityState !== "visible") return;
      const before = changes;
      try {
        const fresh = await request<{ chat: Chat; messages: Message[] }>(`chats/${chat.id}`);
        if (gone) return;
        setMessages(fresh.messages);
        setError("");
        if (before === changes && !running && snap.data) set({ ...snap, data: { ...snap.data, chats: snap.data.chats.map((c) => (c.id === fresh.chat.id ? fresh.chat : c)) } });
      } catch (e) { if (!gone) setError(e instanceof Error ? e.message : ""); }
    };
    void load();
    const every = setInterval(load, 3000);
    return () => { gone = true; clearInterval(every); };
  }, [chat.id, lastId]);
  return { messages, error };
}

const patch = <T extends { id: string }>(rows: T[], id: string, change: NoInfer<Partial<T>>) => rows.map((r) => (r.id === id ? { ...r, ...change } : r));
export type ClientInput = Omit<Client, "id" | "createdAt">;
export type LeadInput = Omit<Lead, "id" | "createdAt" | "firstReplyMinutes" | "stage" | "clientId"> & { id?: string; clientId?: string; newClient?: { name: string; phone: string; optIn: boolean } };
export type PipelineInput = Omit<Pipeline, "id" | "active"> & { id?: string };
export type ListingInput = Omit<Listing, "id" | "ref" | "createdAt" | "status" | "portals"> & { id?: string };
export type UserInput = Pick<User, "name" | "email" | "phone" | "role" | "jobTitle" | "brn" | "brnExpiry"> & { id?: string; password?: string };

export const actions = {
  saveClient: (input: ClientInput, id?: string) => call(id ? "updateClient" : "addClient", { ...input, id }),
  saveLead: (input: LeadInput) => call("saveLead", input),
  moveLead: (id: string, stage: LeadStage) => call("moveLead", { id, stage }, (d) => ({ ...d, leads: patch(d.leads, id, { stage }) })),
  savePipeline: (input: PipelineInput) => call("savePipeline", input),
  setPipelineActive: (id: string, active: boolean) => call("setPipelineActive", { id, active }, (d) => ({ ...d, pipelines: patch(d.pipelines, id, { active }) })),
  deletePipeline: (id: string) => call("deletePipeline", { id }),
  startFollowUp: (leadId: string, pipelineId: string) => call("startFollowUp", { leadId, pipelineId }),
  stopFollowUp: (id: string) => call("stopFollowUp", { id }),
  runFollowUp: (id: string) => call("runFollowUp", { id }),
  saveListing: (input: ListingInput) => call("saveListing", input),
  publishListing: (id: string, portals: Source[]) => call("publishListing", { id, portals }),
  setListingStatus: (id: string, status: "DRAFT" | "RESERVED") => call("setListingStatus", { id, status }),
  addViewing: (input: { leadId: string; listingId: string; date: string; clock: string }) => call("addViewing", input),
  closeViewing: (id: string, status: ViewingStatus, feedback: string) => call("closeViewing", { id, status, feedback }),
  addDeal: (input: { leadId: string; listingId: string; price: number; commissionPercent: number; agentSharePercent: number }) => call("addDeal", input),
  moveDeal: (id: string, stage: DealStage) => call("moveDeal", { id, stage }),
  setDocument: (id: string, name: string, done: boolean) => call("setDocument", { id, name, done }, (d) => ({ ...d, deals: d.deals.map((x) => (x.id === id ? { ...x, documents: x.documents.map((k) => (k.name === name ? { ...k, done } : k)) } : x)) })),
  addInstalment: (id: string, input: { label: string; percent: number; dueOn: string }) => call("addInstalment", { id, ...input }),
  setInstalmentPaid: (id: string, instalmentId: string, paid: boolean) => call("setInstalmentPaid", { id, instalmentId, paid }, (d) => ({ ...d, deals: d.deals.map((x) => (x.id === id ? { ...x, instalments: patch(x.instalments, instalmentId, { paid }) } : x)) })),
  setCommissionReceived: (id: string, received: boolean) => call("setCommissionReceived", { id, received }, (d) => ({ ...d, deals: patch(d.deals, id, { commissionReceived: received }) })),
  saveTask: (input: Omit<Task, "id" | "createdAt">, id?: string) => call("saveTask", { ...input, id }),
  moveTask: (id: string, status: TaskStatus) => call("moveTask", { id, status }, (d) => ({ ...d, tasks: patch(d.tasks, id, { status }) })),
  deleteTask: (id: string) => call("deleteTask", { id }),
  addMemory: (chatId: string, text: string) => call("addMemory", { chatId, text }),
  forgetMemory: (chatId: string, id: string) => call("forgetMemory", { chatId, id }),
  createRoom: (name: string, memberIds: string[]) => call("createRoom", { name, memberIds }),
  openDirect: (userId: string) => call("openDirect", { userId }),
  addToRoom: (roomId: string, userId: string) => call("addToRoom", { roomId, userId }),
  leaveRoom: (roomId: string) => call("leaveRoom", { roomId }),
  sendToRoom: (roomId: string, body: string) => call("sendToRoom", { roomId, body }),
  readRoom: (roomId: string) => call("readRoom", { roomId }, (d) => ({ ...d, rooms: patch(d.rooms, roomId, { unread: 0 }) })),
  saveBoard: (name: string, id?: string) => call("saveBoard", { name, id }),
  deleteBoard: (id: string) => call("deleteBoard", { id }),
  saveList: (input: { id?: string; boardId?: string; name: string }) => call("saveList", input),
  moveList: (id: string, by: 1 | -1) => call("moveList", { id, by }),
  deleteList: (id: string) => call("deleteList", { id }),
  saveCard: (input: Omit<BoardCard, "id" | "comments"> & { id?: string }) => call("saveCard", input),
  moveCard: (id: string, listId: string, beforeId: string | null) => call("moveCard", { id, listId, beforeId }, (d) => ({ ...d, boards: d.boards.map((b) => {
    const card = b.lists.flatMap((l) => l.cards).find((c) => c.id === id);
    if (!card || id === beforeId) return b;
    return { ...b, lists: b.lists.map((l) => {
      const cards = l.cards.filter((c) => c.id !== id);
      if (l.id === listId) { const at = cards.findIndex((c) => c.id === beforeId); cards.splice(at < 0 ? cards.length : at, 0, { ...card, listId }); }
      return { ...l, cards };
    }) };
  }) })),
  deleteCard: (id: string) => call("deleteCard", { id }),
  commentCard: (id: string, body: string) => call("commentCard", { id, body }),
  saveTicket: (input: Pick<Ticket, "title" | "details" | "kind" | "priority" | "assigneeId"> & { id?: string }) => call("saveTicket", input),
  setTicketStatus: (id: string, status: TicketStatus) => call("setTicketStatus", { id, status }, (d) => ({ ...d, tickets: patch(d.tickets, id, { status }) })),
  commentTicket: (id: string, body: string) => call("commentTicket", { id, body }),
  checkIn: (position: Position, note = "") => call("checkIn", { position, note }),
  checkOut: (position: Position | null) => call("checkOut", { position }),
  saveOffice: (input: Omit<Office, "id"> & { id?: string }) => call("saveOffice", input),
  deleteOffice: (id: string) => call("deleteOffice", { id }),
  setWorkStart: (workStart: string) => call("setWorkStart", { workStart }),
  correctAttendance: (id: string, from: string, until: string) => call("correctAttendance", { id, from, until }),
  deleteAttendance: (id: string) => call("deleteAttendance", { id }),
  saveUser: (input: UserInput) => call("saveUser", input),
  resetPassword: (id: string, password: string) => call("resetPassword", { id, password }),
  deactivateUser: (id: string, handTo: string) => call("deactivateUser", { id, handTo }),
  reactivateUser: (id: string) => call("reactivateUser", { id }),
  connectWhatsApp: (number: string) => call("connectWhatsApp", { number }),
  linkWhatsApp: () => call("linkWhatsApp", { confirm: true }),
  setAutoAdd: (on: boolean) => call("setAutoAdd", { on }, (d) => ({ ...d, link: { ...d.link, autoAdd: on } })),
  addSender: (input: { id: string; name: string; kind: ClientKind; language: string }) => call("addSender", input),
  hideSender: (id: string) => call("hideSender", { id }, (d) => ({ ...d, senders: d.senders.filter((x) => x.id !== id) })),
  disconnectWhatsApp: () => call("disconnectWhatsApp", {}),
  setMyAi: (change: Partial<Pick<User, "aiMode" | "aiCalls" | "aiLive" | "aiRingSeconds">>) => call("setMyAi", change, (d) => ({ ...d, users: patch(d.users, d.currentUserId, change) })),
  setMyInstructions: (aiInstructions: string) => call("setMyAi", { aiInstructions }),
  openChat: (clientId: string) => call("openChat", { clientId }),
  readChat: (chatId: string) => call("readChat", { chatId }, (d) => ({ ...d, chats: patch(d.chats, chatId, { unread: 0 }) })),
  sendMessage: (chatId: string, body: string) => call("sendMessage", { chatId, body }),
  setChatAi: (chatId: string, aiMode: AiMode | null) => call("setChatAi", { chatId, aiMode }, (d) => ({ ...d, chats: patch(d.chats, chatId, { aiMode }) })),
  dropDraft: (chatId: string) => call("dropDraft", { chatId }, (d) => ({ ...d, chats: patch(d.chats, chatId, { draft: null }) })),
  testClientMessage: (chatId: string, body: string) => call("testClientMessage", { chatId, body }),
  testClientVoice: async (chatId: string, sound: Blob) => { await request(`chats/${chatId}/voice`, sound); await refresh(); },
  testMissedCall: (chatId: string) => call("testMissedCall", { chatId }),
  aiCall: (clientId: string, goal: string) => call("aiCall", { clientId, goal }),
  endAiCall: (id: string) => call("endAiCall", { id }),
  logCall: (input: Pick<Call, "clientId" | "direction" | "channel" | "outcome" | "summary"> & { minutes: number }) => call("logCall", input),
  saveCompany: (input: Omit<Company, "workStart">) => call("saveCompany", input),
  saveAssistant: (input: Assistant) => call("saveAssistant", input),
};

