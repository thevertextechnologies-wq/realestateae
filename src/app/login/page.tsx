import type { Metadata } from "next";
import { LoginView } from "@/features/sign-in";

export const metadata: Metadata = { title: "Sign in" };

export default function Page() {
  return <LoginView />;
}
