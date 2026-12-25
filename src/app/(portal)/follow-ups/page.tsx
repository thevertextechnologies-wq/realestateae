import type { Metadata } from "next";
import { PipelinesView } from "@/features/pipelines";

export const metadata: Metadata = { title: "AI follow-ups" };

export default function Page() {
  return <PipelinesView />;
}
