"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { MessageCircle, Phone } from "lucide-react";
import { cn } from "@/lib/format";

/** Chats and calls belong together: both happen on WhatsApp. */
export function WhatsAppTabs() {
  const path = usePathname();
  return (
    <nav aria-label="WhatsApp" className="mb-4 flex gap-2">
      {[{ href: "/inbox", label: "Chats", icon: MessageCircle, on: "bg-leaf-dark text-silk", off: "bg-leaf-soft text-leaf-dark" }, { href: "/calls", label: "Calls", icon: Phone, on: "bg-teal-dark text-silk", off: "bg-teal-soft text-teal-dark" }].map(({ href, label, icon: Icon, on, off }) => {
        const active = path.startsWith(href);
        return <Link key={href} href={href} aria-current={active ? "page" : undefined} className={cn("flex min-h-10 items-center gap-2 rounded-full px-5 text-sm font-semibold", active ? on : off)}><Icon size={16} aria-hidden /> {label}</Link>;
      })}
    </nav>
  );
}
