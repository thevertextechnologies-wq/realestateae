import type { Metadata } from "next";
import { ClientsView } from "@/features/clients";

export const metadata: Metadata = { title: "Clients" };

export default function Page() {
  return <ClientsView />;
}
