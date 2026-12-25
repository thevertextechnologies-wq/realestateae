import type { Metadata } from "next";
import { DealView } from "@/features/deals";

export const metadata: Metadata = { title: "Deal" };

export default function Page() {
  return <DealView />;
}
