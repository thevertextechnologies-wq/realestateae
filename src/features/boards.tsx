"use client";
import { useState } from "react";
import { ArrowLeft, ArrowRight, CheckSquare, MessageSquare, Plus, Trash2 } from "lucide-react";
import { isManager } from "@/lib/config";
import { cn, day, isoDay } from "@/lib/format";
import { actions, useNow, useVisible } from "@/lib/store";
import type { Board, BoardCard, CardLabel } from "@/lib/types";
import { Comments } from "@/components/comments";
import { attempt, Avatar, Button, Card, Checkbox, Empty, Field, Form, Input, Modal, PageHeader, Select, Textarea, TextButton, toast } from "@/components/ui";

const colors: Record<CardLabel, [string, string]> = { red: ["bg-brand", "Red"], gold: ["bg-gold", "Gold"], green: ["bg-leaf", "Green"], blue: ["bg-sky", "Blue"], violet: ["bg-violet", "Violet"] };
type Asking = { title: string; label: string; value: string; save: (name: string) => Promise<unknown> };

export function BoardsView() {
  const { boards, users, me } = useVisible();
  const today = isoDay(useNow());
  const [chosen, setChosen] = useState("");
  const [asking, setAsking] = useState<Asking | null>(null);
  const [editing, setEditing] = useState<{ listId: string; cardId?: string } | null>(null);
  const [deleting, setDeleting] = useState<Board | null>(null);
  const [over, setOver] = useState("");
  const board = boards.find((b) => b.id === chosen) ?? boards[0];
  const drop = (e: React.DragEvent, listId: string, beforeId: string | null) => {
    e.preventDefault(); e.stopPropagation(); setOver("");
    const id = e.dataTransfer.getData("text/plain");
    if (board.lists.some((l) => l.cards.some((c) => c.id === id))) void attempt(() => actions.moveCard(id, listId, beforeId));
  };
  const newBoard = () => setAsking({ title: "New board", label: "Name", value: "", save: async (name) => { const id = await actions.saveBoard(name); if (id) setChosen(id); } });
  const open = editing?.cardId ? board?.lists.flatMap((l) => l.cards).find((c) => c.id === editing.cardId) : undefined;
  return (
    <>
      <PageHeader title="Boards" subtitle="Lists and cards for any project. The whole team sees them." action={<>
        {boards.length > 1 && <Select aria-label="Board" value={board.id} onChange={(e) => setChosen(e.target.value)} className="mt-0! w-auto!">{boards.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</Select>}
        <Button variant="primary" onClick={newBoard}><Plus size={16} /> New board</Button></>} />
      {!board ? <Card section="/boards"><Empty>No boards yet. Make one, for example “Marketing” or “Office move”.</Empty></Card> : <>
        <div className="mb-3 flex flex-wrap items-center gap-4"><h2 className="text-lg font-bold">{board.name}</h2><TextButton onClick={() => setAsking({ title: "Rename board", label: "Name", value: board.name, save: (name) => actions.saveBoard(name, board.id) })}>Rename</TextButton>{(board.createdById === me.id || isManager(me)) && <TextButton danger onClick={() => setDeleting(board)}>Delete</TextButton>}</div>
        <div className="-mx-3 flex items-start gap-3 overflow-x-auto px-3 pb-3">
          {board.lists.map((l, i) => (
            <section key={l.id} aria-label={l.name} onDragOver={(e) => { e.preventDefault(); setOver(l.id); }} onDragLeave={() => setOver("")} onDrop={(e) => drop(e, l.id, null)} className={cn("w-72 shrink-0 rounded-3xl border border-t-4 border-navy/8 border-t-sky bg-sky-soft/60 p-3", over === l.id && "ring-2 ring-gold")}>
              <header className="mb-3 flex items-center gap-1 ps-1 text-sm"><button type="button" title="Rename" onClick={() => setAsking({ title: "Rename list", label: "Name", value: l.name, save: (name) => actions.saveList({ id: l.id, name }) })} className="min-w-0 flex-1 truncate text-start font-semibold hover:text-brand">{l.name} <span className="font-normal text-muted">{l.cards.length}</span></button>
                {([["Move list left", ArrowLeft, () => actions.moveList(l.id, -1), i === 0], ["Move list right", ArrowRight, () => actions.moveList(l.id, 1), i === board.lists.length - 1], ["Delete list", Trash2, () => actions.deleteList(l.id), false]] as const).map(([label, Icon, run, off]) => <button key={label} type="button" aria-label={`${label}: ${l.name}`} disabled={off} onClick={() => attempt(run)} className="grid size-8 place-items-center rounded-full text-muted hover:bg-navy/7 disabled:opacity-30"><Icon size={14} /></button>)}</header>
              <ul className="space-y-2">{l.cards.map((c) => { const who = users.find((u) => u.id === c.assigneeId)?.name, done = c.checklist.filter((x) => x.done).length, late = c.dueOn && c.dueOn < today; return (
                <li key={c.id} draggable onDragStart={(e) => e.dataTransfer.setData("text/plain", c.id)} onDragOver={(e) => e.preventDefault()} onDrop={(e) => drop(e, l.id, c.id)} className="cursor-grab rounded-2xl border border-navy/8 bg-silk text-sm">
                  <button type="button" onClick={() => setEditing({ listId: l.id, cardId: c.id })} className="block w-full rounded-2xl p-3 text-start">
                    {c.labels.length > 0 && <span className="mb-2 flex gap-1">{c.labels.map((x) => <span key={x} title={colors[x][1]} className={cn("h-1.5 w-8 rounded-full", colors[x][0])} />)}</span>}
                    <span className="block font-semibold">{c.title}</span>
                    <span className="mt-2 flex flex-wrap items-center gap-3 text-xs text-muted">{c.dueOn && <span className={cn(late && "font-semibold text-red-700")}>{late ? "Overdue: " : ""}{day(c.dueOn)}</span>}{c.checklist.length > 0 && <span className="flex items-center gap-1"><CheckSquare size={13} aria-label="Checklist" />{done}/{c.checklist.length}</span>}{c.comments > 0 && <span className="flex items-center gap-1"><MessageSquare size={13} aria-label="Comments" />{c.comments}</span>}{who && <span className="ms-auto" title={who}><Avatar name={who} size="size-7" /></span>}</span>
                  </button>
                </li>
              ); })}</ul>
              <TextButton className="mt-2" onClick={() => setEditing({ listId: l.id })}><Plus size={14} className="me-1 inline" />Add card</TextButton>
            </section>
          ))}
          <Button className="shrink-0" onClick={() => setAsking({ title: "New list", label: "Name", value: "", save: (name) => actions.saveList({ boardId: board.id, name }) })}><Plus size={16} /> Add list</Button>
        </div>
      </>}
      {asking && <Modal title={asking.title} onClose={() => setAsking(null)}><Form submitLabel="Save" onCancel={() => setAsking(null)} onSubmit={async (v) => { await asking.save(v.name); setAsking(null); }}><Field label={asking.label}><Input name="name" required maxLength={60} defaultValue={asking.value} autoFocus /></Field></Form></Modal>}
      {deleting && <Modal title={`Delete ${deleting.name}?`} onClose={() => setDeleting(null)}><Form submitLabel="Delete" onCancel={() => setDeleting(null)} onSubmit={async () => { await actions.deleteBoard(deleting.id); toast("Board deleted"); setDeleting(null); }}><p className="text-sm">All its lists, cards and comments are deleted. This cannot be undone.</p></Form></Modal>}
      {editing && board && <CardModal key={editing.cardId ?? "new"} board={board} listId={editing.listId} card={open} onClose={() => setEditing(null)} />}
    </>
  );
}

function CardModal({ board, listId, card, onClose }: { board: Board; listId: string; card?: BoardCard; onClose: () => void }) {
  const { users } = useVisible();
  const [list, setList] = useState(card?.checklist ?? []);
  const [item, setItem] = useState("");
  const add = () => { if (item.trim()) { setList([...list, { id: crypto.randomUUID(), text: item.trim(), done: false }]); setItem(""); } };
  return (
    <Modal wide title={card ? "Card" : "New card"} onClose={onClose}>
      <Form submitLabel="Save card" onCancel={onClose} onSubmit={async (v) => {
        const id = await actions.saveCard({ id: card?.id, listId, title: v.title, details: v.details, assigneeId: v.assigneeId || null, dueOn: v.dueOn || null, labels: (Object.keys(colors) as CardLabel[]).filter((x) => v[`label-${x}`] === "on"), checklist: list });
        if (card && id && v.listId !== listId) await actions.moveCard(id, v.listId, null);
        toast("Card saved"); onClose();
      }}>
        <Field label="Title"><Input name="title" required maxLength={150} defaultValue={card?.title} /></Field>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Who does it"><Select name="assigneeId" defaultValue={card?.assigneeId ?? ""}><option value="">Nobody yet</option>{users.filter((u) => u.active || u.id === card?.assigneeId).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</Select></Field>
          <Field label="Due"><Input name="dueOn" type="date" defaultValue={card?.dueOn ?? ""} /></Field>
          {card && <Field label="List"><Select name="listId" defaultValue={listId}>{board.lists.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</Select></Field>}
        </div>
        <Field label="Details"><Textarea name="details" maxLength={4000} defaultValue={card?.details} /></Field>
        <fieldset><legend className="text-sm font-medium">Colours</legend><div className="flex flex-wrap gap-x-5">{(Object.keys(colors) as CardLabel[]).map((x) => <Checkbox key={x} name={`label-${x}`} defaultChecked={card?.labels.includes(x)} label={<span className="flex items-center gap-2"><span className={cn("size-3 rounded-full", colors[x][0])} />{colors[x][1]}</span>} />)}</div></fieldset>
        <fieldset><legend className="text-sm font-medium">Checklist</legend>
          <ul>{list.map((x) => <li key={x.id} className="flex items-center gap-2"><Checkbox className="flex-1" checked={x.done} onChange={(e) => setList(list.map((y) => (y.id === x.id ? { ...y, done: e.target.checked } : y)))} label={<span className={cn(x.done && "text-muted line-through")}>{x.text}</span>} /><button type="button" aria-label={`Remove ${x.text}`} onClick={() => setList(list.filter((y) => y.id !== x.id))} className="grid size-9 place-items-center rounded-full text-red-700 hover:bg-red-50"><Trash2 size={14} /></button></li>)}</ul>
          <div className="flex items-end gap-2"><Input aria-label="New item" placeholder="New item" maxLength={200} value={item} onChange={(e) => setItem(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }} /><Button onClick={add}>Add</Button></div>
        </fieldset>
      </Form>
      {card && <><Comments kind="card" id={card.id} version={card.comments} onSend={(text) => actions.commentCard(card.id, text)} /><TextButton danger className="mt-4" onClick={() => attempt(async () => { await actions.deleteCard(card.id); onClose(); }, "Card deleted")}>Delete card</TextButton></>}
    </Modal>
  );
}
