"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Bot, X } from "lucide-react";
import { canOpen } from "@/lib/config";
import { cn } from "@/lib/format";
import type { Role } from "@/lib/types";
import { sectionColors, sectionOf } from "./sections";
import { Button } from "./ui";

type Step = { path: string; target?: string; title: string; text: string; example?: ReactNode };
const Client = ({ children }: { children: ReactNode }) => <p className="me-auto w-fit max-w-[85%] rounded-2xl border border-navy/10 bg-silk px-3 py-2">{children}</p>;
const Ai = ({ children }: { children: ReactNode }) => <p className="ms-auto w-fit max-w-[85%] rounded-2xl bg-sky-soft px-3 py-2"><span className="flex items-center gap-1 text-xs font-semibold text-sky-dark"><Bot size={12} aria-hidden /> AI</span>{children}</p>;
const Note = ({ children }: { children: ReactNode }) => <p className="text-center text-xs text-muted">{children}</p>;

const steps: Step[] = [
  { path: "/dashboard", target: "nav-/dashboard", title: "Your dashboard", text: "Start here every day. \"Needs you\" lists what is waiting: clients to answer, new leads, permits that end soon and tasks." },
  { path: "/settings", target: "whatsapp", title: "WhatsApp 1: link your phone", text: "Everyone links their own number, the owner too. Press Link my phone, choose all chats or only those with clients, and scan the QR code, like WhatsApp Web. Your phone keeps working." },
  { path: "/settings", target: "ai", title: "WhatsApp 2: choose how the AI helps", text: "Off: only you write. Suggest: the AI writes a draft and you send it. Auto: the AI answers by itself. You can change this for each chat too." },
  { path: "/inbox", target: "chats", title: "WhatsApp 3: your chats", text: "Your conversations with CRM clients are on the left. A dot means unread, and \"Needs a person\" means the AI stopped and waits for you. Only you can read your chats, not even the owner or a manager." },
  { path: "/inbox", target: "new-chat", title: "WhatsApp 4: write to a client", text: "Start a chat with a client from the CRM. The first message needs the client's permission, which you tick in their profile. This protects your number from being blocked.", example: <><Client>Do you have a 2-bedroom in Marina?</Client><Ai>Yes, one at AED 2,450,000. Would you like to see it?</Ai></> },
  { path: "/inbox", title: "WhatsApp 5: when the AI calls you", text: "For discounts, complaints or anything it does not know, the AI tells the client that you will get back, and makes a task for you. It goes on with the chat. When you reply yourself, it waits 10 minutes, then goes on by itself.", example: <><Client>What is your best price?</Client><Note>AI needs you: the client mentioned &quot;best price&quot;</Note></> },
  { path: "/inbox", title: "WhatsApp 6: try it safely", text: "Without a linked phone you can use test mode. Open a chat and press Test: client writes. You play the client and see what the AI answers. Nothing is sent." },
  { path: "/calls", target: "calls", title: "WhatsApp 7: calls", text: "Calls stay in WhatsApp too. Turn on live calls in Settings, and the AI picks up when you do not, talks with the client and writes everything down here. \"AI call\" in a chat or on a lead lets it call a client for you. Without live calls, it answers missed calls with a voice message.", example: <><Note>Missed WhatsApp call</Note><Ai>🎤 Sorry, I missed your call. Send me a voice message and I will help you.</Ai></> },
  { path: "/follow-ups", target: "nav-/follow-ups", title: "AI follow-ups", text: "The AI writes to your leads step by step: a message, a voice message, a call, a task. You choose the steps, the waiting times and the AI's instructions. It stops as soon as the client answers." },
  { path: "/leads", target: "nav-/leads", title: "Leads", text: "Someone who wants to buy or rent. Drag the card from New to Won, or change the stage on the card. Open a lead to see matching listings." },
  { path: "/clients", target: "nav-/clients", title: "Clients", text: "Every person once, with phone, language and notes. The CRM warns you when a number is already there." },
  { path: "/listings", target: "nav-/listings", title: "Listings", text: "Your properties. Without a valid Trakheesi permit a listing cannot be published, and you are warned before a permit ends." },
  { path: "/viewings", target: "nav-/viewings", title: "Viewings", text: "The week at a glance. An agent cannot be booked twice at the same time. Record what the client said afterwards." },
  { path: "/deals", target: "nav-/deals", title: "Deals", text: "From offer to transfer: documents, payment plan and commission. A deal closes only when all documents are ticked." },
  { path: "/team-chat", target: "nav-/team-chat", title: "Team chat", text: "Write to a colleague, a group or everyone. Clients never see it, and only the people in a chat can read it." },
  { path: "/boards", target: "nav-/boards", title: "Boards", text: "Lists and cards like Trello, for any project. Drag a card to the next list. A card has a person, a date, a checklist and comments." },
  { path: "/tickets", target: "nav-/tickets", title: "Tickets", text: "Something is broken or a client complains? Write a ticket, give it to a colleague and follow it until it is closed." },
  { path: "/tasks", target: "nav-/tasks", title: "Tasks", text: "Work for the team. Late tasks also show on the dashboard." },
  { path: "/team", target: "nav-/team", title: "Team", text: "Add people and give each a role. When someone leaves, their work moves to a colleague and their chats stay with the company." },
  { path: "/reports", target: "nav-/reports", title: "Reports", text: "Which source brings leads, how fast agents reply, and the commission earned." },
  { path: "/assistant", target: "nav-/assistant", title: "AI assistant", text: "Teach the AI here: its greeting, the facts it may use and the words that call a person. It only knows these facts and your published listings." },
  { path: "/ai-log", target: "nav-/ai-log", title: "AI log", text: "See what the AI did for every message: which listings it looked up, what it answered, how long it took and why it called a person." },
  { path: "/settings", target: "profile", title: "That is the tour", text: "You can open it again from this menu at any time." },
];

export const tourKey = (userId: string) => `vertex-estate-tour-${userId}`;
type Box = { top: number; left: number; width: number; height: number };

export function Tour({ role, onClose }: { role: Role; onClose: () => void }) {
  const router = useRouter();
  const mine = steps.filter((s) => canOpen(role, s.path));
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
