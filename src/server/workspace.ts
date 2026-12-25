/** Inside the company: team chat, boards and tickets. Clients never see any of it. */
import { z } from "zod";
import type { Prisma, User } from "@/generated/prisma/client";
import type { BoardCard, Comment, Room, Workspace } from "@/lib/types";
import { action, activeColleague, found, id, manager, optionalDay, required, text, type Context } from "./action-kit";
import { db, type Tx } from "./db";
import { refuse } from "./errors";
import { dateOnly, isManager, toDate } from "./people";

// ---------- Who may see what ----------
/** Only the people in a room read it, not even the owner reads other rooms. */
const myRooms = (me: User) => ({ companyId: me.companyId, OR: [{ everyone: true }, { members: { some: { userId: me.id } } }] });
/** A ticket is for who wrote it, who works on it, and the managers. */
const myTickets = (me: User) => ({ companyId: me.companyId, ...(isManager(me) ? {} : { OR: [{ createdById: me.id }, { assigneeId: me.id }] }) });

const room = async ({ tx, me }: Context, x: string) => found(await tx.room.findFirst({ where: { id: x, ...myRooms(me) } }));
const board = async ({ tx, me }: Context, x: string) => found(await tx.board.findFirst({ where: { id: x, companyId: me.companyId } }));
const list = async ({ tx, me }: Context, x: string) => found(await tx.boardList.findFirst({ where: { id: x, board: { companyId: me.companyId } } }));
const card = async ({ tx, me }: Context, x: string) => found(await tx.card.findFirst({ where: { id: x, list: { board: { companyId: me.companyId } } } }));
const ticket = async ({ tx, me }: Context, x: string) => found(await tx.ticket.findFirst({ where: { id: x, ...myTickets(me) } }));
const read = (tx: Tx, roomId: string, userId: string) => tx.roomMember.upsert({ where: { roomId_userId: { roomId, userId } }, create: { roomId, userId }, update: { readAt: new Date() } });
async function people(ctx: Context, ids: string[]) {
  const all = [...new Set([...ids, ctx.me.id])];
  for (const x of all) await activeColleague(ctx, x);
  return all;
}

const priority = z.enum(["LOW", "MEDIUM", "HIGH"]);
const labels = z.array(z.enum(["red", "gold", "green", "blue", "violet"])).max(5).transform((v) => [...new Set(v)]);
const comment = z.object({ id, body: required("a comment", 2000) });

export const workspaceActions = {
  // ---------- Team chat ----------
  createRoom: action(z.object({ name: required("a name", 60, 2), memberIds: z.array(id).max(200) }), async (v, ctx) => {
    const members = await people(ctx, v.memberIds);
    return (await ctx.tx.room.create({ data: { companyId: ctx.me.companyId, name: v.name, members: { create: members.map((userId) => ({ userId })) } } })).id;
  }),
  openDirect: action(z.object({ userId: id }), async (v, ctx) => {
    if (v.userId === ctx.me.id) refuse("Choose a colleague");
    await activeColleague(ctx, v.userId);
    const directKey = [ctx.me.id, v.userId].sort().join(":");
    return (await ctx.tx.room.upsert({ where: { directKey }, create: { companyId: ctx.me.companyId, directKey, members: { create: [ctx.me.id, v.userId].map((userId) => ({ userId })) } }, update: {} })).id;
  }),
  addToRoom: action(z.object({ roomId: id, userId: id }), async (v, ctx) => {
    const r = await room(ctx, v.roomId);
    if (r.directKey || r.everyone) refuse("Nobody can be added to this chat");
    await activeColleague(ctx, v.userId);
    await ctx.tx.roomMember.upsert({ where: { roomId_userId: v }, create: v, update: {} });
  }),
  leaveRoom: action(z.object({ roomId: id }), async (v, ctx) => {
    const r = await room(ctx, v.roomId);
    if (r.directKey || r.everyone) refuse("You cannot leave this chat");
    await ctx.tx.roomMember.deleteMany({ where: { roomId: r.id, userId: ctx.me.id } });
    if (!(await ctx.tx.roomMember.count({ where: { roomId: r.id } }))) await ctx.tx.room.delete({ where: { id: r.id } });
  }),
  sendToRoom: action(z.object({ roomId: id, body: required("a message", 4000) }), async (v, ctx) => {
    const r = await room(ctx, v.roomId);
    await ctx.tx.roomMessage.create({ data: { roomId: r.id, userId: ctx.me.id, body: v.body } });
    await read(ctx.tx, r.id, ctx.me.id);
  }),
  readRoom: action(z.object({ roomId: id }), async (v, ctx) => { await read(ctx.tx, (await room(ctx, v.roomId)).id, ctx.me.id); }),

  // ---------- Boards ----------
  saveBoard: action(z.object({ id: id.optional(), name: required("a name", 60) }), async (v, ctx) => {
    if (v.id) return (await ctx.tx.board.update({ where: { id: (await board(ctx, v.id)).id }, data: { name: v.name } })).id;
    return (await ctx.tx.board.create({ data: { companyId: ctx.me.companyId, createdById: ctx.me.id, name: v.name, lists: { create: ["To do", "Doing", "Done"].map((name, position) => ({ name, position })) } } })).id;
  }),
  deleteBoard: action(z.object({ id }), async (v, ctx) => {
    const b = await board(ctx, v.id);
    if (b.createdById !== ctx.me.id) manager(ctx.me);
    await ctx.tx.board.delete({ where: { id: b.id } });
    await ctx.log(`deleted the board "${b.name}"`);
  }),
  saveList: action(z.object({ id: id.optional(), boardId: id.optional(), name: required("a name", 60) }), async (v, ctx) => {
    if (v.id) return void (await ctx.tx.boardList.update({ where: { id: (await list(ctx, v.id)).id }, data: { name: v.name } }));
    const b = await board(ctx, v.boardId ?? ""), last = await ctx.tx.boardList.findFirst({ where: { boardId: b.id }, orderBy: { position: "desc" } });
    await ctx.tx.boardList.create({ data: { boardId: b.id, name: v.name, position: (last?.position ?? -1) + 1 } });
  }),
  moveList: action(z.object({ id, by: z.union([z.literal(1), z.literal(-1)]) }), async (v, ctx) => {
    const l = await list(ctx, v.id);
    const next = await ctx.tx.boardList.findFirst({ where: { boardId: l.boardId, position: v.by > 0 ? { gt: l.position } : { lt: l.position } }, orderBy: { position: v.by > 0 ? "asc" : "desc" } });
    if (!next) return;
    await ctx.tx.boardList.update({ where: { id: l.id }, data: { position: next.position } });
    await ctx.tx.boardList.update({ where: { id: next.id }, data: { position: l.position } });
  }),
  deleteList: action(z.object({ id }), async (v, ctx) => {
    const l = await list(ctx, v.id);
    if (await ctx.tx.card.count({ where: { listId: l.id } })) refuse("Move or delete the cards in this list first");
    await ctx.tx.boardList.delete({ where: { id: l.id } });
  }),
  saveCard: action(z.object({
    id: id.optional(), listId: id, title: required("a title", 150), details: text(4000), assigneeId: id.nullable(), dueOn: optionalDay, labels,
    checklist: z.array(z.object({ id: z.string().max(40), text: required("the item", 200), done: z.boolean() })).max(50, "Use at most 50 items"),
  }), async ({ id: cardId, listId, ...v }, ctx) => {
    const old = cardId ? await card(ctx, cardId) : null;
    if (v.assigneeId && v.assigneeId !== old?.assigneeId) await activeColleague(ctx, v.assigneeId);
    const data = { ...v, dueOn: toDate(v.dueOn) };
    if (old) return (await ctx.tx.card.update({ where: { id: old.id }, data })).id;
    const l = await list(ctx, listId), last = await ctx.tx.card.findFirst({ where: { listId: l.id }, orderBy: { position: "desc" } });
    return (await ctx.tx.card.create({ data: { ...data, listId: l.id, position: (last?.position ?? 0) + 1 } })).id;
  }),
  /** Puts a card before another one, or at the end of a list. */
  moveCard: action(z.object({ id, listId: id, beforeId: id.nullable() }), async (v, ctx) => {
    const c = await card(ctx, v.id), l = await list(ctx, v.listId);
    if (v.beforeId === c.id) return;
    if (l.boardId !== (await list(ctx, c.listId)).boardId) refuse("This list is on another board");
    const others = await ctx.tx.card.findMany({ where: { listId: l.id, NOT: { id: c.id } }, orderBy: [{ position: "asc" }, { id: "asc" }], select: { id: true } });
    const at = v.beforeId ? others.findIndex((x) => x.id === v.beforeId) : -1;
    others.splice(at < 0 ? others.length : at, 0, { id: c.id });
    await ctx.tx.card.update({ where: { id: c.id }, data: { listId: l.id } });
    for (const [position, x] of others.entries()) await ctx.tx.card.updateMany({ where: { id: x.id, NOT: { position } }, data: { position } });
  }),
  deleteCard: action(z.object({ id }), async (v, ctx) => { await ctx.tx.card.delete({ where: { id: (await card(ctx, v.id)).id } }); }),
  commentCard: action(comment, async (v, ctx) => { await ctx.tx.comment.create({ data: { cardId: (await card(ctx, v.id)).id, userId: ctx.me.id, body: v.body } }); }),

  // ---------- Tickets ----------
  saveTicket: action(z.object({ id: id.optional(), title: required("the problem", 150, 3), details: text(4000), kind: z.enum(["IT", "CLIENT", "PROPERTY", "DOCUMENTS", "OTHER"]), priority, assigneeId: id.nullable() }), async ({ id: ticketId, ...v }, ctx) => {
    const { tx, me } = ctx, old = ticketId ? await ticket(ctx, ticketId) : null;
    if (v.assigneeId && v.assigneeId !== old?.assigneeId) await activeColleague(ctx, v.assigneeId);
    if (old) return (await tx.ticket.update({ where: { id: old.id }, data: v })).id;
    const { ticketCounter } = await tx.company.update({ where: { id: me.companyId }, data: { ticketCounter: { increment: 1 } } });
    return (await tx.ticket.create({ data: { ...v, companyId: me.companyId, createdById: me.id, number: ticketCounter } })).id;
  }),
  setTicketStatus: action(z.object({ id, status: z.enum(["OPEN", "WORKING", "WAITING", "CLOSED"]) }), async (v, ctx) => {
    const t = await ticket(ctx, v.id);
    if (t.status === v.status) return;
    await ctx.tx.ticket.update({ where: { id: t.id }, data: { status: v.status, closedAt: v.status === "CLOSED" ? new Date() : null } });
  }),
  commentTicket: action(comment, async (v, ctx) => {
    const t = await ticket(ctx, v.id);
    await ctx.tx.comment.create({ data: { ticketId: t.id, userId: ctx.me.id, body: v.body } });
    await ctx.tx.ticket.update({ where: { id: t.id }, data: { updatedAt: new Date() } });
  }),
};

/** Someone leaves: their open work goes to a colleague, and they are in no chat any more. */
export async function handOverWork(tx: Tx, from: string, to: string) {
  await tx.card.updateMany({ where: { assigneeId: from }, data: { assigneeId: to } });
  await tx.ticket.updateMany({ where: { assigneeId: from, status: { not: "CLOSED" } }, data: { assigneeId: to } });
  await tx.roomMember.deleteMany({ where: { userId: from, room: { directKey: null } } });
}

// ---------- Reading ----------
export async function loadWorkspace(me: User): Promise<Workspace> {
  const [rooms, boards, tickets] = await Promise.all([
    db.room.findMany({ where: myRooms(me), include: { members: true, messages: { orderBy: { at: "desc" }, take: 1 } } }),
    db.board.findMany({ where: { companyId: me.companyId }, orderBy: { createdAt: "asc" }, include: { lists: { orderBy: { position: "asc" }, include: { cards: { orderBy: [{ position: "asc" }, { id: "asc" }], include: { _count: { select: { comments: true } } } } } } } }),
    db.ticket.findMany({ where: myTickets(me), orderBy: { updatedAt: "desc" }, take: 500, include: { _count: { select: { comments: true } } } }),
  ]);
  const seen = (r: (typeof rooms)[number]) => r.members.find((m) => m.userId === me.id)?.readAt ?? me.createdAt;
  const unread = rooms.length ? await db.roomMessage.groupBy({ by: ["roomId"], where: { userId: { not: me.id }, OR: rooms.map((r) => ({ roomId: r.id, at: { gt: seen(r) } })) }, _count: true }) : [];
  return {
    rooms: rooms.map((r): Room => ({ id: r.id, name: r.name, kind: r.everyone ? "EVERYONE" : r.directKey ? "DIRECT" : "GROUP", memberIds: r.everyone ? [] : r.members.map((m) => m.userId), unread: unread.find((x) => x.roomId === r.id)?._count ?? 0, last: r.messages[0] ? { body: r.messages[0].body.slice(0, 200), userId: r.messages[0].userId, at: r.messages[0].at.getTime() } : null }))
      .sort((a, b) => (b.last?.at ?? 0) - (a.last?.at ?? 0)),
    boards: boards.map((b) => ({ id: b.id, name: b.name, createdById: b.createdById, lists: b.lists.map((l) => ({ id: l.id, name: l.name, cards: l.cards.map((c): BoardCard => ({ id: c.id, listId: l.id, title: c.title, details: c.details, assigneeId: c.assigneeId, dueOn: dateOnly(c.dueOn), labels: c.labels as BoardCard["labels"], checklist: c.checklist as BoardCard["checklist"], comments: c._count.comments })) })) })),
    tickets: tickets.map((t) => ({ id: t.id, number: t.number, title: t.title, details: t.details, kind: t.kind, priority: t.priority, status: t.status, createdById: t.createdById, assigneeId: t.assigneeId, comments: t._count.comments, createdAt: t.createdAt.getTime(), updatedAt: t.updatedAt.getTime(), closedAt: t.closedAt?.getTime() ?? null })),
  };
}
const toComment = (c: Prisma.CommentGetPayload<object>): Comment => ({ id: c.id, userId: c.userId, body: c.body, at: c.at.getTime() });
/** What people wrote in one room, under one card or one ticket. */
export async function loadFeed(me: User, kind: string, x: string): Promise<{ items: Comment[] }> {
  if (kind === "room") {
    if (!(await db.room.findFirst({ where: { id: x, ...myRooms(me) } }))) return refuse("This chat was not found", 404);
    const rows = await db.roomMessage.findMany({ where: { roomId: x }, orderBy: { at: "desc" }, take: 200 });
    return { items: rows.reverse().map((m) => ({ id: m.id, userId: m.userId, body: m.body, at: m.at.getTime() })) };
  }
  const where = kind === "card" ? { cardId: x, card: { list: { board: { companyId: me.companyId } } } } : kind === "ticket" ? { ticketId: x, ticket: myTickets(me) } : refuse("Not found", 404);
  return { items: (await db.comment.findMany({ where, orderBy: { at: "asc" }, take: 500 })).map(toComment) };
}
