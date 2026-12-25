import type { Metadata } from "next";
import { LeadView } from "@/features/leads";

export const metadata: Metadata = { title: "Lead" };

export default function Page() {
  return <LeadView />;
}
