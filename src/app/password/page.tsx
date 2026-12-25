import type { Metadata } from "next";
import { PasswordView } from "@/features/sign-in";

export const metadata: Metadata = { title: "New password" };

export default function Page() {
  return <PasswordView />;
}
