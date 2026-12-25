"use client";
import type { ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { APP_NAME } from "@/lib/config";
import { openFresh, request } from "@/lib/store";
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
        <Field label="Password" hint="Forgotten? Ask your owner or manager for a new one."><Input name="password" type="password" required autoComplete="current-password" /></Field>
      </Form>
    </Panel>
  );
}
export function PasswordView() {
  return (
    <Panel title="Choose a new password" intro="At least 10 characters, with a letter and a number.">
      <Form submitLabel="Save password" onSubmit={async (v) => {
        if (v.next !== v.repeat) throw new Error("The two new passwords are not the same");
        await request("password", { current: v.current, next: v.next });
        open();
      }}>
        <Field label="Current password"><Input name="current" type="password" required autoComplete="current-password" /></Field>
        <Field label="New password"><Input name="next" type="password" required minLength={10} maxLength={72} autoComplete="new-password" /></Field>
        <Field label="New password again"><Input name="repeat" type="password" required autoComplete="new-password" /></Field>
      </Form>
      <Link href="/dashboard" className="mt-4 block text-center text-sm font-semibold text-brand hover:underline">Back</Link>
    </Panel>
  );
}
