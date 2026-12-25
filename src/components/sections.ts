import { BarChart3, Bot, Building2, CalendarDays, Contact, Handshake, KanbanSquare, LayoutDashboard, LifeBuoy, ListChecks, MapPinCheck, MessageCircle, MessagesSquare, Phone, Repeat, ScrollText, Settings, Target, Users, type LucideIcon } from "lucide-react";

/** Every section has its own colour, the same in the menu, the page title and its cards. */
export const sectionColors = {
  navy: { soft: "bg-navy/7", solid: "bg-navy text-silk", edge: "border-t-navy" },
  green: { soft: "bg-leaf-soft", solid: "bg-leaf-dark text-silk", edge: "border-t-leaf" },
  teal: { soft: "bg-teal-soft", solid: "bg-teal-dark text-silk", edge: "border-t-teal" },
  red: { soft: "bg-brand-soft", solid: "bg-brand text-silk", edge: "border-t-brand" },
  blue: { soft: "bg-sky-soft", solid: "bg-sky text-silk", edge: "border-t-sky" },
  gold: { soft: "bg-gold-soft", solid: "bg-gold text-navy-deep", edge: "border-t-gold" },
  violet: { soft: "bg-violet-soft", solid: "bg-violet-dark text-silk", edge: "border-t-violet" },
};
export type SectionColor = keyof typeof sectionColors;
type Section = { href: string; label: string; icon: LucideIcon; color: SectionColor };
export const navigation: { title: string; items: Section[] }[] = [
  { title: "", items: [{ href: "/dashboard", label: "Dashboard", icon: LayoutDashboard, color: "navy" }] },
  { title: "WhatsApp", items: [
    { href: "/inbox", label: "Chats", icon: MessageCircle, color: "green" },
    { href: "/calls", label: "Calls", icon: Phone, color: "teal" },
    { href: "/follow-ups", label: "AI follow-ups", icon: Repeat, color: "violet" },
  ] },
  { title: "Sales", items: [
    { href: "/leads", label: "Leads", icon: Target, color: "red" },
    { href: "/clients", label: "Clients", icon: Contact, color: "blue" },
    { href: "/listings", label: "Listings", icon: Building2, color: "gold" },
    { href: "/viewings", label: "Viewings", icon: CalendarDays, color: "violet" },
    { href: "/deals", label: "Deals", icon: Handshake, color: "green" },
  ] },
  { title: "Team work", items: [
    { href: "/team-chat", label: "Team chat", icon: MessagesSquare, color: "violet" },
    { href: "/boards", label: "Boards", icon: KanbanSquare, color: "blue" },
    { href: "/tickets", label: "Tickets", icon: LifeBuoy, color: "red" },
  ] },
  { title: "Company", items: [
    { href: "/tasks", label: "Tasks", icon: ListChecks, color: "blue" },
    { href: "/attendance", label: "Attendance", icon: MapPinCheck, color: "green" },
    { href: "/team", label: "Team", icon: Users, color: "violet" },
    { href: "/reports", label: "Reports", icon: BarChart3, color: "teal" },
    { href: "/assistant", label: "AI assistant", icon: Bot, color: "gold" },
    { href: "/ai-log", label: "AI log", icon: ScrollText, color: "red" },
    { href: "/settings", label: "Settings", icon: Settings, color: "navy" },
  ] },
];
export const sectionOf = (path: string) => navigation.flatMap((g) => g.items).find((i) => path === i.href || path.startsWith(`${i.href}/`));
