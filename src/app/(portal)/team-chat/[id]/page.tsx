import type { Metadata } from "next";
import { TeamChatView } from "@/features/team-chat";

export const metadata: Metadata = { title: "Team chat" };

export default function Page() {
  return <TeamChatView />;
}
