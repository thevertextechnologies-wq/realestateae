"use client";
import { useId, useState, type ComponentProps } from "react";
import { Check, Circle, Eye, EyeOff } from "lucide-react";
import { cn } from "@/lib/format";
import { passwordRules } from "@/lib/password";
import { Input } from "./ui";

/** A password with a button to see it. `rules` shows what a new one still needs. */
export function PasswordInput({ label, hint, rules, onChange, ...rest }: Omit<ComponentProps<"input">, "type" | "id"> & { label: string; hint?: string; rules?: boolean }) {
  const id = useId();
  const [seen, setSeen] = useState(false);
  const [value, setValue] = useState("");
  const Icon = seen ? EyeOff : Eye;
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium">{label}</label>
      <div className="relative">
        <Input id={id} type={seen ? "text" : "password"} required maxLength={72} autoCapitalize="none" spellCheck={false} aria-describedby={rules || hint ? `${id}-help` : undefined} className="pe-12!" onChange={(e) => { setValue(e.target.value); onChange?.(e); }} {...rest} />
        <button type="button" onClick={() => setSeen(!seen)} aria-label={seen ? "Hide password" : "Show password"} aria-pressed={seen} className="absolute inset-y-0 end-0 grid w-12 place-items-center rounded-2xl text-muted hover:text-ink"><Icon size={18} /></button>
      </div>
      {rules ? <ul id={`${id}-help`} className="mt-2 space-y-1 text-xs">
        {passwordRules.map((r) => { const ok = r.ok(value); return <li key={r.text} className={cn("flex items-center gap-2", ok ? "font-medium text-leaf-dark" : "text-muted")}>{ok ? <Check size={14} aria-label="Done:" /> : <Circle size={14} aria-label="Missing:" />}{r.text}</li>; })}
        <li className="ps-[22px] text-muted">Do not use your name or email in it.</li>
      </ul> : hint && <p id={`${id}-help`} className="mt-1 text-xs text-muted">{hint}</p>}
    </div>
  );
}
