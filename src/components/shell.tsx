"use client";
import { Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronDown, Compass, LogOut, Menu, Settings, TriangleAlert } from "lucide-react";
import { APP_NAME, canOpen, roleLabels } from "@/lib/config";
import { cn, isoDay } from "@/lib/format";
import { currentUser, openFresh, refresh, request, useDb, useNow, useSnapshot, useVisible } from "@/lib/store";
import { navigation, sectionColors } from "./sections";
import { Tour, tourKey } from "./tour";
import { attempt, Avatar, Button, buttonClass, Empty, PageLoading, Toasts } from "./ui";

export function Shell({ children }: { children: ReactNode }) {
  const { data, error } = useSnapshot();
  const ready = !!data;
  const [menu, setMenu] = useState(false);
  const [tour, setTour] = useState(false);
  const me = data && currentUser(data);
  const myId = me?.id;
  // Once for each person on this device.
  useEffect(() => {
    if (!myId) return;
    const timer = setTimeout(() => { try { if (!localStorage.getItem(tourKey(myId))) setTour(true); } catch { /* storage is blocked */ } }, 1000);
    return () => clearTimeout(timer);
  }, [myId]);
  const endTour = useCallback(() => {
    setTour(false);
    try { if (myId) localStorage.setItem(tourKey(myId), "seen"); } catch { /* storage is blocked */ }
  }, [myId]);
  return (
    <div className="min-h-dvh lg:ps-[264px]">
      <Toasts />
      {tour && me && <Tour role={me.role} onClose={endTour} />}
      {menu && <div className="fixed inset-0 z-30 bg-navy-deep/50 lg:hidden" onClick={() => setMenu(false)} />}
      <aside className={cn("dark-panel fixed inset-y-3 start-3 z-40 flex w-[240px] flex-col rounded-3xl p-4 transition-transform duration-300 lg:visible", !menu && "invisible max-lg:-translate-x-[110%]")}>
        <div className="flex items-center gap-2.5 px-1 pb-4 text-lg font-bold"><Image src="/logo.svg" alt="" width={36} height={36} unoptimized /> {APP_NAME}</div>
        <nav aria-label="Main" className="-me-2 flex-1 space-y-4 overflow-y-auto pe-2">
          {ready && <Suspense><Nav onNavigate={() => setMenu(false)} /></Suspense>}
        </nav>
      </aside>
      <header className="sticky top-0 z-20 px-3 pt-3 sm:px-5 lg:px-6">
        <div className="glass flex min-h-13 items-center gap-2 rounded-full p-1.5">
          <button type="button" onClick={() => setMenu(true)} aria-label="Open menu" className="grid size-10 shrink-0 place-items-center rounded-full hover:bg-gold-soft lg:hidden"><Menu size={20} /></button>
          {ready ? <TopBar onTour={() => { setMenu(false); setTour(true); }} /> : <span className="flex-1" />}
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-3 pb-10 pt-6 sm:px-5 lg:px-6">
        <Suspense fallback={<PageLoading />}>{ready ? <><LinkAlert /><Guard>{children}</Guard></> : error ? <Empty><p className="mb-4">{error}</p><Button variant="dark" onClick={() => refresh()}>Try again</Button></Empty> : <PageLoading />}</Suspense>
      </main>
    </div>
  );
}

/** Without a link the AI is silent, and nobody would notice. */
function LinkAlert() {
  const { me, link } = useVisible(), path = usePathname();
  const { live, status } = me.whatsapp;
  if (!canOpen(me.role, "/inbox") || path.startsWith("/settings")) return null;
  const off = status !== "CONNECTED";
  if (!off && (!live || link.serverOnline)) return null;
  return (
    <div role="status" className="mb-4 flex flex-wrap items-center gap-3 rounded-3xl bg-gold-soft px-4 py-3 text-sm text-ink ring-1 ring-gold/50">
      <TriangleAlert size={18} aria-hidden className="shrink-0 text-gold-dark" />
      <p className="min-w-52 flex-1"><b>{off ? "Your WhatsApp is not linked." : "The WhatsApp server is not running."}</b> The AI does not answer messages or calls now. {!off && "Start “start-whatsapp.cmd” on the office computer; what came in during the last two hours is then answered."}</p>
      {off && <Link href="/settings" className={buttonClass("primary")}>Link now</Link>}
    </div>
  );
}

function Guard({ children }: { children: ReactNode }) {
  const { role } = currentUser(useDb());
  if (canOpen(role, usePathname())) return children;
  return <Empty><p className="mb-4">Your role ({roleLabels[role]}) cannot open this page.</p><Link href="/dashboard" className={buttonClass("dark")}>Go to the dashboard</Link></Empty>;
}

function Nav({ onNavigate }: { onNavigate: () => void }) {
  const path = usePathname();
  const { me, chats, leads, tasks, rooms, tickets } = useVisible();
  const today = isoDay(useNow());
  const badges: Record<string, number> = {
    "/inbox": chats.filter((c) => c.userId === me.id && c.unread).length,
    "/team-chat": rooms.filter((r) => r.unread).length,
    "/tickets": tickets.filter((t) => t.assigneeId === me.id && t.status !== "CLOSED").length,
    "/leads": leads.filter((l) => l.stage === "NEW").length,
    "/tasks": tasks.filter((t) => t.assigneeId === me.id && t.status !== "DONE" && t.dueOn && t.dueOn <= today).length,
  };
  return navigation.map((group) => {
    const items = group.items.filter((i) => canOpen(me.role, i.href));
    if (!items.length) return null;
    return (
      <div key={group.title}>
        {group.title && <p className="mb-1.5 px-3 text-xs font-semibold text-white/55">{group.title}</p>}
        <ul className="space-y-0.5">
          {items.map(({ href, label, icon: Icon, color }) => {
            const active = path === href || path.startsWith(`${href}/`);
            return (
              <li key={href} data-tour={`nav-${href}`} className="rounded-2xl">
                <Link href={href} onClick={onNavigate} aria-current={active ? "page" : undefined} className={cn("flex min-h-10 items-center gap-3 rounded-2xl px-2.5 text-sm font-medium transition", active ? "bg-white/15" : "text-white/80 hover:bg-white/10 hover:text-white")}>
                  <span className={cn("grid size-7 shrink-0 place-items-center rounded-full", sectionColors[color].solid, color === "navy" && "ring-1 ring-white/30")}><Icon size={15} /></span>
                  <span className="flex-1">{label}</span>
                  {!!badges[href] && <span className="grid min-w-5 place-items-center rounded-full bg-gold px-1.5 text-xs font-bold text-navy-deep">{badges[href]}</span>}
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
    );
  });
}

function TopBar({ onTour }: { onTour: () => void }) {
  const data = useDb();
  const me = currentUser(data);
  const { live, status } = me.whatsapp, on = status === "CONNECTED", working = live && data.link.serverOnline && data.link.status === "CONNECTED";
  const label = live ? (working ? "WhatsApp: linked" : "WhatsApp: not connected") : on ? "WhatsApp: test mode" : "Link my WhatsApp";
  return (
    <>
      <div className="flex min-w-0 flex-1 items-center gap-2 px-2">
        <span className="truncate text-sm font-semibold">{data.company.name}</span>
      </div>
      <Link href="/settings" aria-label={label} className="flex min-h-10 items-center gap-2 rounded-full px-3 text-sm font-semibold hover:bg-gold-soft">
        <span aria-hidden className={cn("size-2 rounded-full", working ? "bg-leaf" : on ? "bg-gold" : "bg-brand")} />
        <span className="max-sm:hidden">{label}</span>
      </Link>
      <ProfileMenu onTour={onTour} />
    </>
  );
}

function ProfileMenu({ onTour }: { onTour: () => void }) {
  const data = useDb();
  const me = currentUser(data);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => () => setOpen(false), []);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [open]);
  return (
    <div ref={box} data-tour="profile" className="relative rounded-full" onKeyDown={(e) => { if (e.key === "Escape") setOpen(false); }}>
      <button type="button" aria-expanded={open} aria-label="Your account" onClick={() => setOpen(!open)} className="flex items-center gap-2 rounded-full p-0.5 pe-2 hover:bg-gold-soft">
        <Avatar name={me.name} size="size-9" /><span className="max-w-32 truncate text-sm font-semibold max-md:hidden">{me.name}</span><ChevronDown size={15} />
      </button>
      {open && (
        <div className="absolute end-0 top-full mt-3 w-72 animate-pop rounded-3xl bg-silk p-3 shadow-2xl ring-1 ring-navy/10">
          <p className="px-2 text-sm font-semibold">{me.name}</p>
          <p className="px-2 pb-3 text-sm text-muted">{roleLabels[me.role]}</p>
          <Link href="/settings" onClick={() => setOpen(false)} className="mt-2 flex min-h-10 items-center gap-3 rounded-2xl px-2 text-sm font-medium hover:bg-gold-soft"><Settings size={17} /> Settings</Link>
          <button type="button" onClick={() => { setOpen(false); onTour(); }} className="flex min-h-10 w-full items-center gap-3 rounded-2xl px-2 text-sm font-medium hover:bg-gold-soft"><Compass size={17} /> App tour</button>
          <button type="button" onClick={() => attempt(async () => { await request("logout", {}); openFresh("/login"); })} className="flex min-h-10 w-full items-center gap-3 rounded-2xl px-2 text-sm font-medium text-red-700 hover:bg-red-50"><LogOut size={17} /> Log out</button>
        </div>
      )}
    </div>
  );
}
