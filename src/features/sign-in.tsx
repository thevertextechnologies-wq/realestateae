"use client";
import type { ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { APP_NAME } from "@/lib/config";
import { openFresh, request } from "@/lib/store";
import { PasswordInput } from "@/components/password";
import { Field, Form, Input } from "@/components/ui";

function Panel({ title, intro, children }: { title: string; intro: string; children: ReactNode }) {
  return (
    <main className="grid min-h-dvh place-items-center p-4">
      <div className="glass w-full max-w-md rounded-3xl p-7 sm:p-9">
        <Image src="/logo.svg" alt="" width={48} height={48} unoptimized />
        <h1 className="mt-5 text-3xl font-bold tracking-tight">{title}</h1>
        <p className="mb-6 mt-2 text-muted">{intro}</p>
        {children}
      </div>
    </main>
  );
}
const open = () => openFresh("/dashboard");

export function LoginView() {
  return (
    <Panel title={APP_NAME} intro="Leads, listings, deals and WhatsApp for your brokerage, in one place.">
      <Form submitLabel="Sign in" onSubmit={async (v) => { await request("login", { email: v.email, password: v.password }); open(); }}>
        <Field label="Email"><Input name="email" type="email" required autoComplete="username" /></Field>
        <PasswordInput label="Password" hint="Forgotten? Ask your owner or manager for a new one." name="password" maxLength={200} autoComplete="current-password" />
      </Form>
    </Panel>
  );
}
export function PasswordView() {
  return (
    <Panel title="Choose a new password" intro="Only you should know it. Changing it signs you out on all other devices.">
      <Form submitLabel="Save password" onSubmit={async (v) => {
        if (v.next !== v.repeat) throw new Error("The two new passwords are not the same");
        await request("password", { current: v.current, next: v.next });
        open();
      }}>
        <PasswordInput label="Current password" name="current" maxLength={200} autoComplete="current-password" />
        <PasswordInput label="New password" name="next" rules autoComplete="new-password" />
        <PasswordInput label="New password again" name="repeat" autoComplete="new-password" />
      </Form>
      <Link href="/dashboard" className="mt-4 block text-center text-sm font-semibold text-brand hover:underline">Back</Link>
    </Panel>
  );
}
