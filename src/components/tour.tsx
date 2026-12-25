"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Bot, X } from "lucide-react";
import { canOpen } from "@/lib/config";
import { cn } from "@/lib/format";
import type { Role } from "@/lib/types";
import { sectionColors, sectionOf } from "./sections";
import { Button } from "./ui";

type Step = { path: string; target?: string; title: string; text: string; points?: string[]; example?: ReactNode; /** Only for them. */ roles?: Role[] };
const Client = ({ children }: { children: ReactNode }) => <p className="me-auto w-fit max-w-[85%] rounded-2xl border border-navy/10 bg-silk px-3 py-2">{children}</p>;
const Ai = ({ children }: { children: ReactNode }) => <p className="ms-auto w-fit max-w-[85%] rounded-2xl bg-sky-soft px-3 py-2"><span className="flex items-center gap-1 text-xs font-semibold text-sky-dark"><Bot size={12} aria-hidden /> AI</span>{children}</p>;
const Note = ({ children }: { children: ReactNode }) => <p className="text-center text-xs text-muted">{children}</p>;

const steps: Step[] = [
  { path: "/dashboard", target: "nav-/dashboard", title: "Your dashboard", text: "Start here every day.", points: ["\"Needs you\" lists what waits, the most urgent first: clients to answer, new leads, permits that end soon, tickets and tasks. Click a line to go there.", "The coloured numbers on top are links too.", "Numbers in the menu show unread chats, new leads and late tasks."] },
  { path: "/settings", target: "whatsapp", title: "WhatsApp 1: link your phone", text: "Everyone in the team links their own WhatsApp here, the owner too.", points: ["Press Link my phone, then choose: all chats for a business number, or only chats with CRM clients for a number you also use privately.", "On the phone open WhatsApp, Linked devices, Link a device, and scan the QR code.", "Your phone keeps working as before. Old chats arrive within a few minutes."] },
  { path: "/settings", target: "whatsapp", title: "WhatsApp 2: unlink or change your number", text: "Press Unlink to stop. Your inbox is then empty and the AI is silent, but clients, leads and calls stay in the CRM.", points: ["Link the same number again and its chats come back.", "Another number starts with its own chats. The two are never mixed.", "A yellow bar on every page warns you when WhatsApp is not linked or its server is off."] },
  { path: "/settings", target: "ai", title: "WhatsApp 3: choose how the AI helps", text: "This is for your number only.", points: ["Off: only you write.", "Suggest: the AI writes a draft and you send it.", "Auto: the AI answers by itself, day and night.", "Live calls: the AI picks up when you do not, after the seconds you choose.", "Tell the AI in your own words how to write for you."] },
  { path: "/inbox", target: "chats", title: "WhatsApp 4: your chats", text: "Your conversations with clients. Nobody else can read them, not even the owner or a manager.", points: ["A green number means unread messages.", "\"For you\" means the AI asked for you.", "Open a chat to see the client's leads, calls and what the AI remembers about them on the right.", "At the top of a chat you can choose Off, Suggest or Auto for this client only."] },
  { path: "/inbox", target: "new-chat", title: "WhatsApp 5: write to a client", text: "Start a chat with a client from the CRM. The first message needs the client's permission, which you tick in their profile. This protects your number from being blocked.", example: <><Client>Do you have a 2-bedroom in Marina?</Client><Ai>Yes, one at AED 2,450,000. Would you like to see it?</Ai></> },
  { path: "/inbox", title: "WhatsApp 6: when the AI needs you", text: "For discounts, complaints or anything it does not know, the AI tells the client that you will get back, and makes a task for you. It goes on with the chat. When you reply yourself, it waits 10 minutes, then goes on by itself.", example: <><Client>What is your best price?</Client><Note>AI needs you: the client mentioned &quot;best price&quot;</Note></> },
  { path: "/inbox", title: "WhatsApp 7: try it safely", text: "Without a linked phone you can use test mode, under Settings. Open a chat and press Test: client writes. You play the client and see what the AI answers. Nothing is sent." },
  { path: "/calls", target: "calls", title: "WhatsApp 8: AI calls", text: "The AI talks with clients in WhatsApp calls, from your own number.", points: ["It picks up when you do not answer.", "A client who writes \"can you call me?\" is called right away.", "Press AI call in a chat or on a lead, and say what the call is for.", "Afterwards you find the summary and every word here, and a new lead when the client told what they want."], example: <><Client>Can we talk on a call?</Client><Ai>I am calling you right now.</Ai></> },
  { path: "/follow-ups", target: "nav-/follow-ups", title: "AI follow-ups", text: "The AI keeps in touch with your leads, so nobody is forgotten.", points: ["Make a pipeline: what starts it, then the steps. A step is a message, a voice message, a call or a task.", "Choose how long to wait before each step, and the hours in which it may write.", "It stops as soon as the client answers, and never writes to someone who said stop."] },
  { path: "/leads", target: "nav-/leads", title: "Leads", text: "Someone who wants to buy or rent.", points: ["Drag the card from New to Won, or change the stage on the card.", "Open a lead to see listings that match the area, the bedrooms and the budget.", "From there you can write, let the AI call, plan a viewing or start a follow-up."] },
  { path: "/clients", target: "nav-/clients", title: "Clients", text: "Every person once, with phone, language and notes.", points: ["The CRM warns you when a number is already there.", "Tick the permission for WhatsApp only when the client agreed.", "Tick \"does not want automatic follow-ups\" and the AI never writes or calls first."] },
  { path: "/listings", target: "nav-/listings", title: "Listings", text: "Your properties. The AI offers only what is published here, so keep prices up to date.", points: ["Without a valid Trakheesi permit a listing cannot be published.", "You are warned before a permit ends."] },
  { path: "/viewings", target: "nav-/viewings", title: "Viewings", text: "The week at a glance.", points: ["An agent cannot be booked twice at the same time.", "When a client asks the AI for a viewing, you get a task to confirm it.", "Record what the client said afterwards."] },
  { path: "/deals", target: "nav-/deals", title: "Deals", text: "From offer to transfer.", points: ["Tick the documents as they come in. A deal closes only when all are there.", "Add the payment plan for off-plan sales.", "Commission, VAT and the agent's share are worked out for you."] },
  { path: "/team-chat", target: "nav-/team-chat", title: "Team chat", text: "Write to a colleague, a group or everyone. Clients never see it, and only the people in a chat can read it." },
  { path: "/boards", target: "nav-/boards", title: "Boards", text: "Lists and cards like Trello, for any project. Drag a card to the next list. A card has a person, a date, a checklist and comments." },
  { path: "/tickets", target: "nav-/tickets", title: "Tickets", text: "Something is broken or a client complains? Write a ticket, give it to a colleague and follow it until it is closed." },
  { path: "/tasks", target: "nav-/tasks", title: "Tasks", text: "Work for the team, also what the AI hands over to you. Late tasks show on the dashboard." },
  { path: "/attendance", target: "check-in", title: "Attendance 1: check in and out", text: "Press Check in when you arrive and Check out when you leave, best on your phone.", points: ["The browser asks for your location. Allow it.", "Within the circle around an office you are checked in at once.", "Somewhere else, such as at a viewing, you say why. Managers see it.", "Your place is saved only at these two moments, never in between."] },
  { path: "/attendance", target: "team-today", roles: ["OWNER", "MANAGER"], title: "Attendance 2: the team today", text: "See who is at which office, who works outside and who has not come yet. The same card is on your dashboard.", points: ["For someone outside you see the distance, the reason and a map link.", "Who comes more than 10 minutes late is marked."] },
  { path: "/attendance", target: "offices", roles: ["OWNER"], title: "Attendance 3: your offices", text: "Only the owner sets the places.", points: ["Stand in the office, press Add office and then \"I am here: use my live location\".", "Choose Main office or Branch, and how many metres around it count.", "Not there? Copy the location from Google Maps.", "Below, set when the working day starts."] },
  { path: "/attendance", target: "hours", title: "Attendance: hours of the month", text: "Days, hours and late arrivals for every month. A forgotten check-out is marked; a manager can correct it, and the entry then says so." },
  { path: "/team", target: "nav-/team", title: "Team", text: "Add your people and give each a role.", points: ["Press Add team member, enter the email and a first password. They choose their own at the first sign-in.", "Then they link their own WhatsApp under Settings.", "The role decides what someone sees. The list is at the bottom of the page.", "When someone leaves, press Deactivate: their work moves to a colleague."] },
  { path: "/reports", target: "nav-/reports", title: "Reports", text: "Which source brings leads, how fast agents reply, and the commission earned." },
  { path: "/assistant", target: "nav-/assistant", title: "AI assistant", text: "Teach the AI here, for the whole company.", points: ["Its greeting and working hours.", "Questions and answers it may use, such as fees or office times.", "Words that call a person, such as \"best price\".", "It knows only these facts and your published listings, and never makes up a price."] },
  { path: "/ai-log", target: "nav-/ai-log", title: "AI log", text: "See what the AI did for every message: which listings it looked up, what it answered, how long it took and why it asked for a person." },
  { path: "/settings", target: "profile", title: "That is the tour", text: "You can open it again from this menu at any time." },
];

export const tourKey = (userId: string) => `vertex-estate-tour-${userId}`;
type Box = { top: number; left: number; width: number; height: number };

export function Tour({ role, onClose }: { role: Role; onClose: () => void }) {
  const router = useRouter();
  const mine = steps.filter((s) => canOpen(role, s.path) && (!s.roles || s.roles.includes(role)));
  const [index, setIndex] = useState(0);
  const [box, setBox] = useState<Box | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const step = mine[index];
  useEffect(() => { router.push(step.path); heading.current?.focus(); }, [router, step]);
  useEffect(() => {
    // Pages load and scroll, so keep following the place we point at.
    let shown = "", scrolled = false;
    const follow = () => {
      const element = step.target ? [...document.querySelectorAll(`[data-tour="${step.target}"]`)].find((e) => e.getClientRects().length && getComputedStyle(e).visibility !== "hidden") : undefined;
      if (element && !scrolled) { scrolled = true; element.scrollIntoView({ block: "center" }); }
      const r = element?.getBoundingClientRect();
      const next = r ? { top: r.top - 6, left: r.left - 6, width: r.width + 12, height: r.height + 12 } : null;
      if (JSON.stringify(next) !== shown) { shown = JSON.stringify(next); setBox(next); }
    };
    const start = setTimeout(follow, 0), timer = setInterval(follow, 150);
    return () => { clearTimeout(start); clearInterval(timer); };
  }, [step]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [onClose]);
  const section = sectionOf(step.path);
  const colors = sectionColors[section?.color ?? "navy"], Icon = section?.icon;
  // On a wide screen, stay out of the way of the highlighted place.
  const low = box && box.top + box.height / 2 > window.innerHeight / 2, right = box && box.left > window.innerWidth / 2;
  return (
    <>
      {box ? <div aria-hidden className="pointer-events-none fixed z-50 rounded-3xl ring-4 ring-gold transition-all duration-200" style={{ ...box, boxShadow: "0 0 0 4px var(--color-gold), 0 0 0 9999px rgb(12 15 20 / 0.5)" }} /> : <div aria-hidden className="pointer-events-none fixed inset-0 z-50 bg-navy-deep/50" />}
      <section role="dialog" aria-label="App tour" className={cn("fixed inset-x-3 z-[60] max-h-[70dvh] overflow-y-auto rounded-3xl border-t-8 bg-silk p-5 shadow-2xl sm:inset-x-auto sm:w-[25rem]", colors.edge, low ? "top-3 sm:top-6" : "bottom-3 sm:bottom-6", right ? "sm:left-[280px]" : "sm:right-6")}>
        <div className="mb-2 flex items-center gap-3">
          {Icon && <span className={cn("grid size-9 shrink-0 place-items-center rounded-xl", colors.solid)}><Icon size={18} aria-hidden /></span>}
          <h2 ref={heading} tabIndex={-1} className="min-w-0 flex-1 text-lg font-bold outline-none">{step.title}</h2>
          <button type="button" onClick={onClose} aria-label="Close the tour" className="grid size-9 shrink-0 place-items-center rounded-full hover:bg-gold-soft"><X size={17} /></button>
        </div>
        <p className="text-sm leading-relaxed">{step.text}</p>
        {step.points && <ul className="mt-2 list-disc space-y-1 ps-5 text-sm leading-relaxed marker:text-gold-dark">{step.points.map((p) => <li key={p}>{p}</li>)}</ul>}
        {step.example && <div aria-label="Example" className="inset-panel mt-3 space-y-2 rounded-2xl p-3 text-sm">{step.example}</div>}
        <div className="mt-4 flex items-center gap-2">
          <span className="flex-1 text-sm tabular-nums text-muted">{index + 1} of {mine.length}</span>
          {index > 0 && <Button onClick={() => setIndex(index - 1)}>Back</Button>}
          {index < mine.length - 1 ? <Button variant="primary" onClick={() => setIndex(index + 1)}>Next</Button> : <Button variant="primary" onClick={onClose}>Finish</Button>}
        </div>
      </section>
    </>
  );
}
