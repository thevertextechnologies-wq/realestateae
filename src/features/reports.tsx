"use client";
import { sourceLabels } from "@/lib/config";
import { percent, shortMoney } from "@/lib/format";
import { useVisible } from "@/lib/store";
import type { Source } from "@/lib/types";
import { BarTable, Card, Empty, PageHeader } from "@/components/ui";
import { commission } from "./deals";

const average = (values: number[]) => (values.length ? Math.round(values.reduce((a, b) => a + b, 0) / values.length) : null);

export function ReportsView() {
  const { leads, deals, users, stats: totals } = useVisible();
  const sources = (Object.keys(sourceLabels) as Source[]).map((s) => { const rows = leads.filter((l) => l.source === s); return { s, total: rows.length, won: rows.filter((l) => l.stage === "WON").length }; }).filter((x) => x.total).sort((a, b) => b.total - a.total);
  const done = deals.filter((d) => d.stage === "COMPLETED");
  const agents = users.filter((u) => u.role === "AGENT").map((u) => {
    const mine = leads.filter((l) => l.agentId === u.id);
    return { u, leads: mine.length, won: mine.filter((l) => l.stage === "WON").length, reply: average(mine.flatMap((l) => l.firstReplyMinutes ?? [])), earned: done.filter((d) => d.agentId === u.id).reduce((n, d) => n + commission(d).total, 0) };
  });
  const reply = average(leads.flatMap((l) => l.firstReplyMinutes ?? []));
  const stats = [["Leads won", `${percent(leads.filter((l) => l.stage === "WON").length, leads.length)}%`], ["Average first reply", reply === null ? "–" : `${reply} min`], ["Replies sent by AI", `${percent(totals.sentByAi, totals.sentByAi + totals.sentByPeople)}%`], ["Commission of completed deals", shortMoney(done.reduce((n, d) => n + commission(d).total, 0))]];
  return (
    <>
      <PageHeader title="Reports" subtitle="All time" />
      <dl className="mb-5 grid grid-cols-2 gap-4 lg:grid-cols-4">{stats.map(([label, value], i) => <div key={label} className={`rounded-3xl border border-t-4 border-navy/8 p-5 ${["border-t-leaf bg-leaf-soft", "border-t-sky bg-sky-soft", "border-t-violet bg-violet-soft", "border-t-gold bg-gold-soft"][i]}`}><dt className="text-sm text-muted">{label}</dt><dd className="mt-1 text-2xl font-bold">{value}</dd></div>)}</dl>
      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="Where leads come from" section="/leads">{sources.length ? <BarTable head={["Source", "Leads"]} rows={sources.map((x) => ({ label: sourceLabels[x.s], value: x.total, text: String(x.total) }))} /> : <Empty>No leads yet.</Empty>}</Card>
        <Card title="Won leads by source" section="/deals">{sources.some((x) => x.won) ? <BarTable head={["Source", "Won"]} rows={sources.map((x) => ({ label: sourceLabels[x.s], value: x.won, text: String(x.won) }))} /> : <Empty>No won leads yet.</Empty>}</Card>
        <Card title="Agents" section="/team" className="overflow-x-auto lg:col-span-2"><table className="w-full min-w-[560px] text-sm"><thead className="text-xs text-muted"><tr>{["Agent", "Leads", "Won", "First reply", "Commission earned", "Calls missed"].map((h, i) => <th key={h} className={`pb-3 font-medium ${i ? "text-end" : "text-start"}`}>{h}</th>)}</tr></thead>
          <tbody className="divide-y divide-line tabular-nums">{agents.map((a) => <tr key={a.u.id}><th scope="row" className="py-3 text-start font-semibold">{a.u.name}</th><td className="text-end">{a.leads}</td><td className="text-end">{a.won}</td><td className="text-end">{a.reply === null ? "–" : `${a.reply} min`}</td><td className="text-end">{shortMoney(a.earned)}</td><td className="text-end">{totals.missedCalls[a.u.id] ?? 0}</td></tr>)}</tbody></table></Card>
      </div>
    </>
  );
}
