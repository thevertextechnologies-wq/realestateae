import type { Metadata } from "next";
import { AiLogView } from "@/features/ai-log";

export const metadata: Metadata = { title: "AI log" };

export default function Page() {
  return <AiLogView />;
}
