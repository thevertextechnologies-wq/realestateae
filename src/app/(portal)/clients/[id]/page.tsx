import type { Metadata } from "next";
import { ClientView } from "@/features/clients";

export const metadata: Metadata = { title: "Client" };

export default function Page() {
  return <ClientView />;
}
