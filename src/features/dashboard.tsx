"use client";
import Link from "next/link";
import { canOpen, REPLIED, sourceLabels, stageLabels } from "@/lib/config";
import { ago, cn, day, daysBetween, isoDay, shortMoney, time } from "@/lib/format";
import { permitState } from "@/lib/permit";
import { useNow, useVisible } from "@/lib/store";
import type { LeadStage } from "@/lib/types";
import { sectionColors, sectionOf } from "@/components/sections";
import { BarTable, Card, Empty, PageHeader } from "@/components/ui";
import { Today } from "./attendance";
import { commission } from "./deals";

export function DashboardView() {
  const { me, leads, everyone: clients, chats, calls, viewings, deals, tasks, listings, users, company, activity, rooms, tickets, boards, offices, present } = useVisible();
  const now = useNow(), today = isoDay(now);
  const may = (path: string) => canOpen(me.role, path);
  const nameOf = (id?: string) => clients.find((c) => c.id === id)?.name ?? "Client";
  const mineOrAll = (agentId: string) => me.role !== "AGENT" || agentId === me.id;

  // Everything that needs a person, most urgent first.
  const todo: { key: string; href: string; text: string; note: string; urgent?: boolean }[] = [
    ...chats.filter((c) => c.userId === me.id && ((c.handover && c.handover !== REPLIED) || c.unread || c.draft)).map((c) => ({ key: c.id, href: `/inbox/${c.id}`, text: `Reply to ${nameOf(c.clientId)}`, note: (c.handover !== REPLIED ? c.handover : null) ?? (c.draft ? "The AI wrote a draft" : "New message"), urgent: !!c.handover && c.handover !== REPLIED })),
    ...(may("/leads") ? leads.filter((l) => l.stage === "NEW").map((l) => ({ key: l.id, href: `/leads/${l.id}`, text: `New lead: ${nameOf(l.clientId)}`, note: `${sourceLabels[l.source]}, waiting ${ago(l.createdAt, now)}`, urgent: now - l.createdAt > 3_600_000 })) : []),
    ...(may("/leads") ? leads.filter((l) => l.followUpOn && l.followUpOn <= today && l.stage !== "WON" && l.stage !== "LOST" && l.stage !== "NEW").map((l) => ({ key: `f${l.id}`, href: `/leads/${l.id}`, text: `Follow up with ${nameOf(l.clientId)}`, note: l.followUpOn! < today ? `Was due ${day(l.followUpOn)}` : "Today", urgent: l.followUpOn! < today })) : []),
    ...(may("/listings") ? listings.filter((l) => l.status !== "CLOSED" && mineOrAll(l.agentId) && permitState(l, today, company.permitWarningDays) !== "VALID").map((l) => {
      const state = permitState(l, today, company.permitWarningDays);
      return { key: l.id, href: `/listings/${l.id}`, text: `${l.ref}: ${state === "MISSING" ? "no permit" : state === "EXPIRED" ? "permit expired" : "permit ends soon"}`, note: state === "EXPIRING" ? `${daysBetween(today, l.permitExpiry)} days left` : "Cannot be advertised", urgent: state === "EXPIRED" && l.status === "PUBLISHED" };
    }) : []),
    ...(may("/team") ? users.filter((u) => u.active && u.brnExpiry && daysBetween(today, u.brnExpiry) <= 30).map((u) => ({ key: u.id, href: "/team", text: `${u.name}: broker card`, note: `Expires ${day(u.brnExpiry)}`, urgent: u.brnExpiry < today })) : []),
    ...rooms.filter((r) => r.unread).map((r) => ({ key: r.id, href: `/team-chat/${r.id}`, text: r.kind === "DIRECT" ? `Message from ${users.find((u) => u.id === r.last?.userId)?.name ?? "a colleague"}` : `New in ${r.name}`, note: r.last?.body ?? "", urgent: false })),
    ...tickets.filter((t) => t.assigneeId === me.id && t.status !== "CLOSED").map((t) => ({ key: t.id, href: "/tickets", text: `Ticket #${t.number}: ${t.title}`, note: `Open for ${ago(t.createdAt, now)}`, urgent: t.priority === "HIGH" })),
    ...boards.flatMap((b) => b.lists.slice(0, -1).flatMap((l) => l.cards.filter((c) => c.assigneeId === me.id && c.dueOn && c.dueOn <= today).map((c) => ({ key: c.id, href: "/boards", text: c.title, note: `${b.name}, ${c.dueOn! < today ? `was due ${day(c.dueOn)}` : "due today"}`, urgent: c.dueOn! < today })))),
    ...tasks.filter((t) => t.assigneeId === me.id && t.status !== "DONE" && t.dueOn && t.dueOn <= today).map((t) => ({ key: t.id, href: "/tasks", text: t.title, note: t.dueOn! < today ? `Was due ${day(t.dueOn)}` : "Due today", urgent: t.dueOn! < today })),
    ...(offices.length && me.role !== "OWNER" && !present.some((a) => a.userId === me.id) ? [{ key: "check-in", href: "/attendance", text: "Check in", note: "You have not checked in today", urgent: false }] : []),
  ].sort((a, b) => Number(!!b.urgent) - Number(!!a.urgent));

  const open = deals.filter((d) => d.stage !== "COMPLETED");
  const stats: [string, string, string, string][] = [];
  if (may("/leads")) stats.push(["Open leads", String(leads.filter((l) => l.stage !== "WON" && l.stage !== "LOST").length), `${leads.filter((l) => l.stage === "NEW").length} without a reply`, "/leads"]);
  if (may("/deals")) stats.push(["Open deals", shortMoney(open.reduce((n, d) => n + d.price, 0)), `${shortMoney(open.reduce((n, d) => n + commission(d).total, 0))} commission`, "/deals"]);
  if (may("/listings")) stats.push(["Published listings", String(listings.filter((l) => l.status === "PUBLISHED" && mineOrAll(l.agentId)).length), `${listings.filter((l) => l.status === "DRAFT" && mineOrAll(l.agentId)).length} drafts`, "/listings"]);
  stats.push(["Calls handled by AI", String(calls.filter((c) => c.handledBy === "AI").length), `${calls.filter((c) => c.outcome === "MISSED").length} missed`, "/calls"]);
  const planned = viewings.filter((v) => v.status === "PLANNED" && isoDay(v.startsAt) >= today).sort((a, b) => a.startsAt - b.startsAt).slice(0, 5);
  const link = (href: string) => <Link href={href} className="text-sm font-semibold text-brand hover:underline">See all</Link>;
  return (
    <>
      <PageHeader title={`Hello, ${me.name.split(" ")[0]}`} subtitle={todo.length ? `${todo.length} ${todo.length === 1 ? "thing needs" : "things need"} you` : "Nothing is waiting for you"} />
      <dl className="mb-5 grid grid-cols-2 gap-4 lg:grid-cols-4">{stats.map(([label, value, note, href]) => (
        <div key={label} className={cn("relative rounded-3xl border border-t-4 border-navy/8 p-5 transition hover:shadow-lg", sectionColors[sectionOf(href)!.color].soft, sectionColors[sectionOf(href)!.color].edge)}><dt className="text-sm text-muted"><Link href={href} className="after:absolute after:inset-0 after:rounded-3xl">{label}</Link></dt><dd className="mt-1"><span className="block text-2xl font-bold">{value}</span><span className="text-sm text-muted">{note}</span></dd></div>
      ))}</dl>
      {may("/team") && offices.length > 0 && <div className="mb-5"><Today /></div>}
      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="Needs you" section="/dashboard">{!todo.length ? <Empty>All done.</Empty> : <ul className="max-h-96 divide-y divide-line overflow-y-auto">{todo.map((t) => (
          <li key={t.key}><Link href={t.href} className="flex items-center gap-3 py-2.5 text-sm hover:text-brand"><span aria-hidden className={cn("size-2 shrink-0 rounded-full", t.urgent ? "bg-brand" : "bg-gold")} /><span className="min-w-0 flex-1"><span className="block truncate font-semibold">{t.text}</span><span className="block truncate text-muted">{t.note}</span></span></Link></li>
        ))}</ul>}</Card>
        {may("/viewings") && <Card title="Next viewings" section="/viewings" action={link("/viewings")}>{!planned.length ? <Empty>None planned.</Empty> : <ul className="divide-y divide-line">{planned.map((v) => (
          <li key={v.id} className="flex justify-between gap-3 py-2.5 text-sm"><span className="min-w-0"><span className="block font-semibold">{nameOf(leads.find((l) => l.id === v.leadId)?.clientId)}</span><span className="block truncate text-muted">{listings.find((l) => l.id === v.listingId)?.title}</span></span><span className="shrink-0 text-end"><span className="block font-semibold tabular-nums">{time(v.startsAt)}</span><span className="text-muted">{isoDay(v.startsAt) === today ? "Today" : day(isoDay(v.startsAt))}</span></span></li>
        ))}</ul>}</Card>}
        {may("/leads") && <Card title="Leads by stage" section="/leads" action={link("/leads")}><BarTable head={["Stage", "Leads"]} rows={(Object.keys(stageLabels) as LeadStage[]).map((s) => { const n = leads.filter((l) => l.stage === s).length; return { label: stageLabels[s], value: n, text: String(n) }; })} /></Card>}
        {may("/team") && <Card title="Latest changes" section="/team"><ul className="divide-y divide-line">{activity.slice(0, 7).map((a) => <li key={a.id} className="flex justify-between gap-3 py-2.5 text-sm"><span className="min-w-0"><b className="font-semibold">{users.find((u) => u.id === a.userId)?.name}</b> {a.text}</span><span className="shrink-0 text-muted">{ago(a.at, now)}</span></li>)}</ul></Card>}
      </div>
    </>
  );
}
