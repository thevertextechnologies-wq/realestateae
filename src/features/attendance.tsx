"use client";
import { useEffect, useRef, useState } from "react";
import { LocateFixed, LogIn, LogOut, MapPin, Plus } from "lucide-react";
import { isManager, officeKinds, roleLabels } from "@/lib/config";
import { cn, day, duration, isoDay, time } from "@/lib/format";
import { mapLink, MAX_ACCURACY, metres, nearest, type Position } from "@/lib/place";
import { follow, here } from "@/lib/position";
import { actions, request, useNow, useVisible } from "@/lib/store";
import type { Attendance, Office, OfficeKind, Place, User } from "@/lib/types";
import { Alert, attempt, Avatar, Badge, Button, Card, Empty, errorText, Field, Form, Input, Modal, Options, PageHeader, Select, TextButton, toast } from "@/components/ui";

const worked = (a: Attendance, now: number) => (a.forgot ? 0 : Math.max(0, Math.round(((a.outAt ?? now) - a.inAt) / 60_000)));
const Map = ({ place }: { place: Place | null }) => place && <a href={mapLink(place)} target="_blank" rel="noreferrer" className="font-semibold text-brand hover:underline">Map</a>;
/** "Main office", or how far away. */
const where = (office: string, place: Place | null) => office || (place ? (place.near ? `${metres(place.away)} from ${place.near}` : "Outside") : "Place not shared");

/** Check in when away, check out when at work. */
export function CheckButton() {
  const { me, present, offices } = useVisible();
  const [busy, setBusy] = useState(false);
  const [outside, setOutside] = useState<{ at: Position; text: string } | null>(null);
  const open = present.find((a) => a.userId === me.id && !a.outAt && !a.forgot);
  const checkIn = async () => {
    const at = await here(), near = nearest(offices, at);
    if (near && !near.inside && at.accuracy <= MAX_ACCURACY) return setOutside({ at, text: `You are ${metres(near.away)} from ${near.office.name}.` });
    await actions.checkIn(at);
    toast("You are checked in");
  };
  const checkOut = async () => {
    // Without a position it still works, so nobody is stuck.
    await actions.checkOut(await here().catch(() => null));
    toast("You are checked out");
  };
  return (
    <>
      <Button variant={open ? "dark" : "primary"} disabled={busy} onClick={async () => { setBusy(true); await attempt(open ? checkOut : checkIn); setBusy(false); }}>{open ? <LogOut size={16} /> : <LogIn size={16} />} {busy ? "Finding your place…" : open ? "Check out" : "Check in"}</Button>
      {outside && <Modal title="You are not at an office" onClose={() => setOutside(null)}>
        <Form submitLabel="Check in outside" onCancel={() => setOutside(null)} onSubmit={async (v) => { await actions.checkIn(outside.at, v.note); toast("You are checked in, outside the office"); setOutside(null); }}>
          <Alert tone="gold">{outside.text} You can still check in, but managers see that you were not at an office, and where.</Alert>
          <Field label="Why do you work outside?"><Input name="note" required minLength={3} maxLength={200} placeholder="Viewing in Dubai Marina" /></Field>
        </Form>
      </Modal>}
    </>
  );
}

export function AttendanceView() {
  const { me, offices, company } = useVisible();
  return (
    <>
      <PageHeader title="Attendance" subtitle="Your place is saved only when you check in or out, not in between" action={<span data-tour="check-in" className="rounded-full"><CheckButton /></span>} />
      <div className="space-y-5">
        {!offices.length && <Alert tone="gold">{me.role === "OWNER" ? "Add your office below first. Until then nobody can check in." : "No office has been set up yet. The owner has to add one before anyone can check in."}</Alert>}
        {isManager(me) && <Today />}
        {me.role === "OWNER" && <Offices key={company.workStart} />}
        <Month />
      </div>
    </>
  );
}

const stateOf = (rows: Attendance[]) => {
  const open = rows.find((a) => !a.outAt && !a.forgot), last = open ?? rows[0];
  return { last, tone: open ? (open.inOffice ? "green" as const : "gold" as const) : last ? "blue" as const : "grey" as const, text: open ? (open.inOffice ? `At ${open.inOffice}` : "Works outside") : last ? "Left" : "Not in yet" };
};
/** Everyone, right now. */
export function Today() {
  const { users, present } = useVisible(), now = useNow();
  // The owner is listed only when they check in themselves.
  const team = users.filter((u) => u.active && (u.role !== "OWNER" || present.some((a) => a.userId === u.id))).map((u) => { const rows = present.filter((a) => a.userId === u.id); return { u, rows, ...stateOf(rows) }; });
  const working = team.filter((t) => t.tone === "green" || t.tone === "gold").length;
  return (
    <Card title={`Team today: ${working} of ${team.length} at work`} section="/attendance" tour="team-today">
      {!team.length ? <Empty>No team members yet. Add them under Team.</Empty> : <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{team.map(({ u, rows, last, tone, text }) => (
        <li key={u.id} className="flex items-start gap-3 rounded-2xl bg-leaf-soft/60 p-3 text-sm">
          <Avatar name={u.name} />
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-center justify-between gap-2"><b className="truncate font-semibold">{u.name}</b><Badge tone={tone}>{text}</Badge></span>
            <span className="block text-muted">{last ? `${time(rows.at(-1)!.inAt)}${last.outAt ? ` to ${time(last.outAt)}` : ""}, ${duration(rows.reduce((n, a) => n + worked(a, now), 0))}` : roleLabels[u.role]}</span>
            {last && !last.inOffice && <span className="block">{where("", last.inPlace)}{last.note && `: ${last.note}`} <Map place={last.inPlace} /></span>}
            {rows.some((a) => a.late > 0) && <Badge tone="red">{duration(rows.find((a) => a.late > 0)!.late)} late</Badge>}
          </span>
        </li>
      ))}</ul>}
    </Card>
  );
}

function Month() {
  const { me, users, present } = useVisible(), now = useNow(), manages = isManager(me);
  const [month, setMonth] = useState(""), shown = month || isoDay(now).slice(0, 7);
  const [who, setWho] = useState("");
  const [loaded, setLoaded] = useState<{ month: string; rows: Attendance[]; error: string } | null>(null);
  const [version, setVersion] = useState(0);
  const [editing, setEditing] = useState<Attendance | null>(null);
  const latest = present.map((a) => a.id + a.outAt + a.inAt).join();
  useEffect(() => {
    let gone = false;
    request<{ rows: Attendance[] }>(`attendance?month=${shown}`).then((d) => { if (!gone) setLoaded({ month: shown, rows: d.rows, error: "" }); }, (e) => { if (!gone) setLoaded({ month: shown, rows: [], error: errorText(e) }); });
    return () => { gone = true; };
  }, [shown, latest, version]);
  const data = loaded?.month === shown ? loaded : null, rows = data?.rows ?? [];
  const nameOf = (id: string) => users.find((u) => u.id === id)?.name ?? "";
  const totals = users.map((u) => ({ u, rows: rows.filter((a) => a.userId === u.id) })).filter((t) => t.rows.length);
  const mayCorrect = (a: Attendance) => me.role === "OWNER" || (manages && a.userId !== me.id);
  const list = rows.filter((a) => !who || a.userId === who);
  return (
    <Card title={manages ? "Hours of the team" : "My hours"} section="/attendance" tour="hours" action={<span className="flex flex-wrap gap-2">{manages && <Select aria-label="Person" value={who} onChange={(e) => setWho(e.target.value)} className="mt-0! w-auto!"><option value="">Everyone</option>{totals.map(({ u }) => <option key={u.id} value={u.id}>{u.name}</option>)}</Select>}<Input aria-label="Month" type="month" value={shown} max={isoDay(now).slice(0, 7)} onChange={(e) => { if (e.target.value) { setMonth(e.target.value); setWho(""); } }} className="mt-0! w-auto!" /></span>}>
      {!data ? <Empty>Loading…</Empty> : data.error ? <Alert>{data.error}</Alert> : !rows.length ? <Empty>No attendance in this month.</Empty> : <>
        <dl className="mb-4 flex flex-wrap gap-3">{totals.filter(({ u }) => !who || u.id === who).map(({ u, rows: r }) => {
          const late = r.filter((a) => a.late).length;
          return <div key={u.id} className="rounded-2xl bg-teal-soft px-4 py-2 text-sm"><dt className="font-semibold">{u.name}</dt><dd className="text-muted">{duration(r.reduce((n, a) => n + worked(a, now), 0))}, {new Set(r.map((a) => isoDay(a.inAt))).size} days{late > 0 && <b className="text-red-700">, late {late} times</b>}</dd></div>;
        })}</dl>
        <div className="overflow-x-auto"><table className="w-full min-w-[720px] text-sm">
          <thead className="text-xs text-muted"><tr>{[...(manages ? ["Person"] : []), "Day", "In", "Out", "Time", "Notes", ""].map((h, i) => <th key={i} className="pb-3 pe-4 text-start font-medium">{h}</th>)}</tr></thead>
          <tbody className="divide-y divide-line">{list.map((a) => <tr key={a.id} className="align-top">
            {manages && <td className="py-3 pe-4 font-semibold">{nameOf(a.userId)}</td>}
            <td className="whitespace-nowrap py-3 pe-4">{day(isoDay(a.inAt))}</td>
            <td className="py-3 pe-4"><b className="font-semibold tabular-nums">{time(a.inAt)}</b><span className="block text-muted">{where(a.inOffice, a.inPlace)} {!a.inOffice && <Map place={a.inPlace} />}</span></td>
            <td className="py-3 pe-4">{a.outAt ? <><b className="font-semibold tabular-nums">{time(a.outAt)}</b><span className="block text-muted">{where(a.outOffice, a.outPlace)} {!a.outOffice && <Map place={a.outPlace} />}</span></> : a.forgot ? "–" : "Still at work"}</td>
            <td className="whitespace-nowrap py-3 pe-4 tabular-nums">{a.forgot ? "–" : duration(worked(a, now))}</td>
            <td className="py-3 pe-4"><span className="flex flex-wrap gap-1">{a.late > 0 && <Badge tone="red">{duration(a.late)} late</Badge>}{!a.inOffice && <Badge tone="gold">Outside</Badge>}{a.forgot && <Badge tone="red">No check-out</Badge>}{a.corrected && <Badge tone="blue">Corrected</Badge>}</span>{a.note && <span className="block text-muted">{a.note}</span>}</td>
            <td className="py-3">{mayCorrect(a) && <TextButton onClick={() => setEditing(a)}>Correct</TextButton>}</td>
          </tr>)}</tbody>
        </table></div>
      </>}
      {editing && <Correct entry={editing} user={users.find((u) => u.id === editing.userId)} onClose={() => { setEditing(null); setVersion((v) => v + 1); }} />}
    </Card>
  );
}
const clockOf = (at: number) => new Date(at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Dubai" });
function Correct({ entry, user, onClose }: { entry: Attendance; user?: User; onClose: () => void }) {
  const [sure, setSure] = useState(false);
  return (
    <Modal title={`${user?.name ?? ""}, ${day(isoDay(entry.inAt))}`} onClose={onClose}>
      <Form submitLabel="Save times" onCancel={onClose} onSubmit={async (v) => { await actions.correctAttendance(entry.id, v.from, v.until); toast("Times corrected"); onClose(); }}>
        <div className="grid gap-4 sm:grid-cols-2"><Field label="Check in"><Input name="from" type="time" required defaultValue={clockOf(entry.inAt)} /></Field><Field label="Check out" hint="Earlier than the check-in means after midnight."><Input name="until" type="time" defaultValue={entry.outAt ? clockOf(entry.outAt) : ""} /></Field></div>
        <p className="text-sm text-muted">The entry is marked as corrected, and the change is written down. {sure ? <TextButton danger onClick={async () => { if (await attempt(() => actions.deleteAttendance(entry.id), "Entry deleted")) onClose(); }}>Yes, delete this entry</TextButton> : <TextButton danger onClick={() => setSure(true)}>Delete this entry</TextButton>}</p>
      </Form>
    </Modal>
  );
}

function Offices() {
  const { offices, company } = useVisible();
  const [editing, setEditing] = useState<Office | "new" | null>(null);
  const [deleting, setDeleting] = useState<Office | null>(null);
  return (
    <Card title="Offices and branches" section="/listings" tour="offices" action={<Button variant="primary" onClick={() => setEditing("new")}><Plus size={16} /> Add office</Button>}>
      <p className="mb-3 text-sm text-muted">Stand in the office and use your live location, or type it in. Whoever checks in within the circle counts as at the office.</p>
      {!offices.length ? <Empty>No office yet.</Empty> : <ul className="grid gap-3 md:grid-cols-2">{offices.map((o) => (
        <li key={o.id} className={cn("rounded-2xl p-4 text-sm", o.kind === "OFFICE" ? "bg-gold-soft" : "bg-sky-soft")}>
          <span className="flex items-center justify-between gap-2"><b className="flex min-w-0 items-center gap-2 font-semibold"><MapPin size={16} aria-hidden className="shrink-0" /><span className="truncate">{o.name}</span></b><Badge tone={o.kind === "OFFICE" ? "gold" : "blue"}>{officeKinds[o.kind]}</Badge></span>
          <span className="mt-1 block text-muted">{[o.address, `${o.radiusM} m around it`].filter(Boolean).join(", ")}</span>
          <span className="mt-2 flex gap-4"><a href={mapLink(o)} target="_blank" rel="noreferrer" className="font-semibold text-brand hover:underline">Map</a><TextButton onClick={() => setEditing(o)}>Edit</TextButton><TextButton danger onClick={() => setDeleting(o)}>Delete</TextButton></span>
        </li>
      ))}</ul>}
      <div className="mt-4 max-w-sm border-t border-line pt-4"><Form submitLabel="Save start time" onSubmit={async (v) => { await actions.setWorkStart(v.workStart); toast("Saved"); }}><Field label="The working day starts at" hint="More than 10 minutes later counts as late. Empty: nobody is late."><Input name="workStart" type="time" defaultValue={company.workStart} /></Field></Form></div>
      {editing && <OfficeModal office={editing === "new" ? undefined : editing} first={!offices.length} onClose={() => setEditing(null)} />}
      {deleting && <Modal title={`Delete ${deleting.name}`} onClose={() => setDeleting(null)}><Form submitLabel="Delete" onCancel={() => setDeleting(null)} onSubmit={async () => { await actions.deleteOffice(deleting.id); toast("Office deleted"); setDeleting(null); }}><p className="text-sm">Nobody can check in there any more. Past attendance stays.</p></Form></Modal>}
    </Card>
  );
}

const readSpot = (text: string) => {
  const m = /^\s*(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)\s*$/.exec(text);
  if (!m) throw new Error("Enter the location like 25.0805, 55.1403");
  return { latitude: Number(m[1]), longitude: Number(m[2]) };
};
function OfficeModal({ office, first, onClose }: { office?: Office; first: boolean; onClose: () => void }) {
  const [spot, setSpot] = useState(office ? `${office.latitude}, ${office.longitude}` : "");
  const [live, setLive] = useState<{ on: boolean; accuracy: number | null; error: string }>({ on: false, accuracy: null, error: "" });
  const stop = useRef(() => {});
  useEffect(() => () => stop.current(), []);
  const end = () => { stop.current(); stop.current = () => {}; setLive((l) => ({ ...l, on: false })); };
  const start = () => {
    let best = Infinity;
    setLive({ on: true, accuracy: null, error: "" });
    stop.current = follow((p) => {
      if (p.accuracy >= best) return;
      best = p.accuracy;
      setSpot(`${p.latitude.toFixed(6)}, ${p.longitude.toFixed(6)}`);
      setLive({ on: true, accuracy: Math.round(p.accuracy), error: "" });
    }, (e) => { stop.current(); setLive({ on: false, accuracy: null, error: e.message }); });
  };
  let link = "";
  try { link = mapLink(readSpot(spot)); } catch { /* Not typed in completely. */ }
  return (
    <Modal title={office ? "Edit office" : "Add office"} onClose={onClose}>
      <Form submitLabel="Save" onCancel={onClose} onSubmit={async (v) => { await actions.saveOffice({ id: office?.id, name: v.name, kind: v.kind as OfficeKind, address: v.address, ...readSpot(spot), radiusM: Number(v.radiusM) }); toast("Office saved"); onClose(); }}>
        <div className="grid gap-4 sm:grid-cols-2"><Field label="Name"><Input name="name" required minLength={2} maxLength={80} placeholder="Business Bay" defaultValue={office?.name} /></Field><Field label="This is a"><Select name="kind" defaultValue={office?.kind ?? (first ? "OFFICE" : "BRANCH")}><Options of={officeKinds} /></Select></Field></div>
        <div className="space-y-2 rounded-2xl bg-teal-soft p-4 text-sm">
          <Button variant="dark" onClick={live.on ? end : start}><LocateFixed size={16} /> {live.on ? "This is the place, stop" : "I am here: use my live location"}</Button>
          {live.on && live.accuracy === null && <p role="status">Finding you…</p>}
          {live.accuracy !== null && <p role="status">{live.accuracy > 100 ? `Known only to ${metres(live.accuracy)}. Use a phone with GPS, or copy the location from Google Maps.` : `Found, exact to ${live.accuracy} m.${live.on ? " It gets better while you wait." : ""}`}</p>}
          {live.error && <Alert>{live.error}</Alert>}
          <Field label="Location" hint="Or in Google Maps: right-click the building and click the numbers to copy them."><Input required placeholder="25.0805, 55.1403" value={spot} onChange={(e) => { end(); setSpot(e.target.value); }} /></Field>
          {link && <a href={link} target="_blank" rel="noreferrer" className="font-semibold text-brand hover:underline">Check it on the map</a>}
        </div>
        <div className="grid gap-4 sm:grid-cols-2"><Field label="Circle in metres" hint="100 m suits most buildings."><Input name="radiusM" type="number" min={30} max={2000} required defaultValue={office?.radiusM ?? 100} /></Field><Field label="Address"><Input name="address" maxLength={200} defaultValue={office?.address} /></Field></div>
      </Form>
    </Modal>
  );
}
