"use client";
import { useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { priorityLabels, taskLabels } from "@/lib/config";
import { cn, day, isoDay } from "@/lib/format";
import { actions, useNow, useVisible } from "@/lib/store";
import type { Task, TaskStatus } from "@/lib/types";
import { attempt, Avatar, Badge, Button, Form, Modal, Options, PageHeader, Segmented, Select, toast } from "@/components/ui";
import { TaskModal } from "./forms";

export function TasksView() {
  const { tasks, users, me } = useVisible();
  const today = isoDay(useNow());
  const [whose, setWhose] = useState<"all" | "mine">("all");
  const [editing, setEditing] = useState<Task | "new" | null>(null);
  const [deleting, setDeleting] = useState<Task | null>(null);
  const shown = tasks.filter((t) => whose === "all" || t.assigneeId === me.id);
  return (
    <>
      <PageHeader title="Tasks" action={<><Segmented label="Whose tasks" options={[["all", "Everyone"], ["mine", "Mine"]]} value={whose} onChange={setWhose} /><Button variant="primary" onClick={() => setEditing("new")}><Plus size={16} /> Add task</Button></>} />
      <div className="grid gap-4 md:grid-cols-3">
        {(Object.keys(taskLabels) as TaskStatus[]).map((status) => {
          const column = shown.filter((t) => t.status === status).sort((a, b) => (a.dueOn ?? "9").localeCompare(b.dueOn ?? "9"));
          return (
            <section key={status} aria-label={taskLabels[status]} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const id = e.dataTransfer.getData("text/plain"); if (tasks.some((t) => t.id === id)) attempt(() => actions.moveTask(id, status)); }} className={cn("rounded-3xl border border-t-4 border-navy/8 p-3", { TODO: "border-t-brand bg-brand-soft/60", DOING: "border-t-gold bg-gold-soft/60", DONE: "border-t-leaf bg-leaf-soft/60" }[status])}>
              <h2 className="mb-3 flex justify-between px-1 text-sm font-semibold">{taskLabels[status]}<span className="text-muted">{column.length}</span></h2>
              <ul className="space-y-2">{column.map((t) => {
                const who = users.find((u) => u.id === t.assigneeId)?.name ?? "", late = t.dueOn && t.dueOn < today && status !== "DONE";
                return (
                  <li key={t.id} draggable onDragStart={(e) => e.dataTransfer.setData("text/plain", t.id)} className="cursor-grab rounded-2xl border border-navy/8 bg-silk p-3 text-sm">
                    <p className={cn("font-semibold", status === "DONE" && "text-muted line-through")}>{t.title}</p>
                    {t.details && <p className="mt-1 whitespace-pre-wrap text-muted">{t.details}</p>}
                    <p className="mt-2 flex flex-wrap items-center gap-2"><Badge tone={t.priority === "HIGH" ? "red" : "grey"}>{priorityLabels[t.priority]}</Badge>{t.dueOn && <span className={cn("text-xs", late ? "font-semibold text-red-700" : "text-muted")}>{late ? "Overdue: " : ""}{day(t.dueOn)}</span>}</p>
                    <div className="mt-2 flex items-center gap-1"><Avatar name={who} size="size-7" /><span className="min-w-0 flex-1 truncate ps-1 text-xs text-muted">{who}</span>
                      <Select aria-label="Status" value={t.status} onChange={(e) => attempt(() => actions.moveTask(t.id, e.target.value as TaskStatus))} className="mt-0! min-h-8! w-auto! px-2! py-0!"><Options of={taskLabels} /></Select>
                      <button type="button" aria-label={`Edit ${t.title}`} onClick={() => setEditing(t)} className="grid size-8 place-items-center rounded-full hover:bg-gold-soft"><Pencil size={14} /></button>
                      <button type="button" aria-label={`Delete ${t.title}`} onClick={() => setDeleting(t)} className="grid size-8 place-items-center rounded-full text-red-700 hover:bg-red-50"><Trash2 size={14} /></button></div>
                  </li>
                );
              })}{!column.length && <li className="py-6 text-center text-sm text-muted">None</li>}</ul>
            </section>
          );
        })}
      </div>
      {editing && <TaskModal task={editing === "new" ? undefined : editing} onClose={() => setEditing(null)} />}
      {deleting && <Modal title="Delete task" onClose={() => setDeleting(null)}><Form submitLabel="Delete" onCancel={() => setDeleting(null)} onSubmit={async () => { await actions.deleteTask(deleting.id); toast("Task deleted"); setDeleting(null); }}><p className="text-sm">Delete &quot;{deleting.title}&quot;? This cannot be undone.</p></Form></Modal>}
    </>
  );
}
