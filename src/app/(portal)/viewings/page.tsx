import type { Metadata } from "next";
import { ViewingsView } from "@/features/viewings";

export const metadata: Metadata = { title: "Viewings" };

export default function Page() {
  return <ViewingsView />;
}
