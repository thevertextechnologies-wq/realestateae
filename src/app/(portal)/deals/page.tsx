import type { Metadata } from "next";
import { DealsView } from "@/features/deals";

export const metadata: Metadata = { title: "Deals" };

export default function Page() {
  return <DealsView />;
}
