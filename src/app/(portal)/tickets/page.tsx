import type { Metadata } from "next";
import { TicketsView } from "@/features/tickets";

export const metadata: Metadata = { title: "Tickets" };

export default function Page() {
  return <TicketsView />;
}
