import type { Metadata } from "next";
import { CallsView } from "@/features/calls";

export const metadata: Metadata = { title: "Calls" };

export default function Page() {
  return <CallsView />;
}
