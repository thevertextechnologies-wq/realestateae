import type { Metadata } from "next";
import { BoardsView } from "@/features/boards";

export const metadata: Metadata = { title: "Boards" };

export default function Page() {
  return <BoardsView />;
}
