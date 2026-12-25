import type { Metadata } from "next";
import { ListingView } from "@/features/listings";

export const metadata: Metadata = { title: "Listing" };

export default function Page() {
  return <ListingView />;
}
