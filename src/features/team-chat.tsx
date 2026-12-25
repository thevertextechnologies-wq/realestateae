"use client";
import { useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, Hash, Plus, Users } from "lucide-react";
import { ago, cn, dateTime } from "@/lib/format";
import { actions, useNow, useVisible } from "@/lib/store";
import type { Room, User } from "@/lib/types";
import { useFeed } from "@/lib/use-feed";
import { Writer } from "@/components/comments";
import { attempt, Avatar, Button, Checkbox, Empty, Field, Form, Input, Modal, PageHeader, Select, TextButton, toast } from "@/components/ui";

const titleOf = (room: Room, users: User[], myId: string) => (room.kind === "DIRECT" ? (users.find((u) => u.id === room.memberIds.find((x) => x !== myId))?.name ?? "Colleague") : room.name);

export function TeamChatView() {
  const { id } = useParams<{ id?: string }>();
  const { rooms, users, me } = useVisible();
  const now = useNow(), router = useRouter();
  const [starting, setStarting] = useState<"group" | null>(null);
  const colleagues = users.filter((u) => u.active && u.id !== me.id);
  const room = rooms.find((r) => r.id === id);
  const talking = new Set(rooms.filter((r) => r.kind === "DIRECT").flatMap((r) => r.memberIds));
  return (
    <>
      <PageHeader title="Team chat" subtitle="Only for colleagues. Clients never see this, and only the people in a chat can read it." action={<Button variant="primary" onClick={() => setStarting("group")}><Plus size={16} /> New group</Button>} />
      <div className="glass grid h-[calc(100dvh-13rem)] min-h-96 overflow-hidden rounded-3xl md:grid-cols-[280px_1fr]">
        <aside className={cn("min-h-0 overflow-y-auto border-e border-line p-2", id && "max-md:hidden")}>
          <ul>{rooms.map((r) => { const title = titleOf(r, users, me.id); return (
            <li key={r.id}><Link href={`/team-chat/${r.id}`} aria-current={r.id === id ? "page" : undefined} className={cn("flex items-center gap-3 rounded-2xl p-2.5 text-sm", r.id === id ? "bg-gold-soft" : "hover:bg-navy/5")}>
              {r.kind === "DIRECT" ? <Avatar name={title} /> : <span className="grid size-10 shrink-0 place-items-center rounded-full bg-violet-soft">{r.kind === "EVERYONE" ? <Users size={17} /> : <Hash size={17} />}</span>}
              <span className="min-w-0 flex-1"><span className="flex justify-between gap-2"><span className="truncate font-semibold">{title}</span>{r.last && <span className="shrink-0 text-xs text-muted">{ago(r.last.at, now)}</span>}</span><span className="block truncate text-muted">{r.last ? `${r.last.userId === me.id ? "You: " : ""}${r.last.body}` : "No messages yet"}</span></span>
              {r.unread > 0 && <span className="grid min-w-5 place-items-center rounded-full bg-brand px-1.5 text-xs font-bold text-silk">{r.unread}</span>}
            </Link></li>
          ); })}</ul>
          {colleagues.some((u) => !talking.has(u.id)) && <><h2 className="mt-4 px-2.5 pb-1 text-xs font-semibold text-muted">Colleagues</h2><ul>{colleagues.filter((u) => !talking.has(u.id)).map((u) => <li key={u.id}><button type="button" onClick={() => attempt(async () => router.push(`/team-chat/${await actions.openDirect(u.id)}`))} className="flex w-full items-center gap-3 rounded-2xl p-2.5 text-start text-sm hover:bg-navy/5"><Avatar name={u.name} size="size-8" /><span className="truncate">{u.name}</span></button></li>)}</ul></>}
        </aside>
        {room ? <RoomThread key={room.id} room={room} title={titleOf(room, users, me.id)} /> : <div className={cn("grid place-items-center", !id && "max-md:hidden")}><Empty>{id ? <>This chat was not found. <Link href="/team-chat" className="font-semibold text-brand">All chats</Link></> : "Choose a chat or a colleague."}</Empty></div>}
      </div>
      {starting && <Modal title="New group" onClose={() => setStarting(null)}><Form submitLabel="Create group" onCancel={() => setStarting(null)} onSubmit={async (v) => { const roomId = await actions.createRoom(v.name, colleagues.filter((u) => v[`u-${u.id}`] === "on").map((u) => u.id)); setStarting(null); router.push(`/team-chat/${roomId}`); }}>
        <Field label="Name"><Input name="name" required minLength={2} maxLength={60} placeholder="Marina team" /></Field>
        <fieldset><legend className="text-sm font-medium">Who is in it</legend><div className="max-h-60 overflow-y-auto">{colleagues.map((u) => <Checkbox key={u.id} name={`u-${u.id}`} label={u.name} />)}{!colleagues.length && <p className="py-2 text-sm text-muted">Nobody else is in the team yet.</p>}</div></fieldset>
      </Form></Modal>}
    </>
  );
}

function RoomThread({ room, title }: { room: Room; title: string }) {
  const { users, me } = useVisible(), router = useRouter();
  const { items, error } = useFeed("room", room.id, room.last?.at);
  const [adding, setAdding] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const lastId = items?.at(-1)?.id, unread = room.unread > 0;
  useEffect(() => { box.current?.scrollTo({ top: box.current.scrollHeight }); }, [lastId]);
  useEffect(() => { if (unread) actions.readRoom(room.id).catch(() => {}); }, [room.id, unread]);
  const nameOf = (x: string) => users.find((u) => u.id === x)?.name ?? "Someone";
  const outside = users.filter((u) => u.active && !room.memberIds.includes(u.id));
  return (
    <section className="flex min-h-0 min-w-0 flex-col">
      <header className="flex flex-wrap items-center gap-3 border-b border-line p-3 text-sm"><Link href="/team-chat" aria-label="All chats" className="grid size-9 place-items-center rounded-full hover:bg-gold-soft md:hidden"><ArrowLeft size={18} /></Link>
        <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{title}</span><span className="block truncate text-muted">{room.kind === "EVERYONE" ? "The whole company" : room.kind === "GROUP" ? room.memberIds.map((x) => nameOf(x).split(" ")[0]).join(", ") : "Only you two"}</span></span>
        {room.kind === "GROUP" && <>{outside.length > 0 && <TextButton onClick={() => setAdding(true)}>Add</TextButton>}<TextButton danger onClick={() => attempt(async () => { await actions.leaveRoom(room.id); router.push("/team-chat"); }, "You left the group")}>Leave</TextButton></>}
      </header>
      <div ref={box} className="min-h-0 flex-1 overflow-y-auto p-4">
        {!items ? <Empty>{error || "Loading messages…"}</Empty> : !items.length && <Empty>No messages yet. Say hello.</Empty>}
        <ul aria-live="polite" className="space-y-2">{items?.map((m) => <li key={m.id} className={cn("flex", m.userId === me.id && "justify-end")}><div className={cn("max-w-[80%] rounded-3xl px-4 py-2.5 text-sm", m.userId === me.id ? "bg-navy text-silk" : "border border-navy/8 bg-silk")}>
          {m.userId !== me.id && room.kind !== "DIRECT" && <span className="block text-xs font-semibold text-violet-dark">{nameOf(m.userId)}</span>}<span dir="auto" className="block whitespace-pre-wrap break-words">{m.body}</span><span className={cn("mt-0.5 block text-end text-xs", m.userId === me.id ? "text-silk/70" : "text-muted")}>{dateTime(m.at)}</span></div></li>)}</ul>
      </div>
      <div className="border-t border-line p-3"><Writer label="Write a message" onSend={(text) => actions.sendToRoom(room.id, text)} /></div>
      {adding && <Modal title={`Add to ${title}`} onClose={() => setAdding(false)}><Form submitLabel="Add" onCancel={() => setAdding(false)} onSubmit={async (v) => { await actions.addToRoom(room.id, v.userId); toast("Added"); setAdding(false); }}><Field label="Colleague" hint="They can also read the earlier messages."><Select name="userId">{outside.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</Select></Field></Form></Modal>}
    </section>
  );
}
