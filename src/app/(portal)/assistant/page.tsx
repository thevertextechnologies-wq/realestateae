import type { Metadata } from "next";
import { AssistantView } from "@/features/assistant";

export const metadata: Metadata = { title: "AI assistant" };

export default function Page() {
  return <AssistantView />;
}
