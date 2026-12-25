import type { Metadata } from "next";
import { ListingsView } from "@/features/listings";

export const metadata: Metadata = { title: "Listings" };

export default function Page() {
  return <ListingsView />;
}
