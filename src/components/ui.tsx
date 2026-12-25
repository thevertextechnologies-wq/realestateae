"use client";
import { useLayoutEffect, useRef, useState, useSyncExternalStore, type ButtonHTMLAttributes, type ComponentProps, type ReactNode, type SubmitEvent } from "react";
import { Check, Search, X } from "lucide-react";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/format";
import { sectionColors, sectionOf } from "./sections";
import { buttonClass, type variants } from "./button-class";

export { buttonClass };

export function Button({ variant = "plain", className, type = "button", ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: keyof typeof variants }) {
  return <button type={type} className={buttonClass(variant, className)} {...rest} />;
}
export const TextButton = ({ danger, className, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { danger?: boolean }) => (
  <button type="button" className={cn("min-h-8 text-sm font-semibold hover:underline disabled:opacity-50", danger ? "text-red-700" : "text-brand", className)} {...rest} />
);

const tones = {
  red: "bg-brand-soft text-brand-dark",
  gold: "bg-gold-soft text-gold-dark",
  blue: "bg-sky-soft text-sky-dark",
  green: "bg-leaf-soft text-leaf-dark",
  grey: "bg-navy/7 text-ink/80",
  dark: "bg-navy text-silk",
  violet: "bg-violet-soft text-violet-dark",
  teal: "bg-teal-soft text-teal-dark",
};
export type Tone = keyof typeof tones;
export const Badge = ({ tone = "grey", children }: { tone?: Tone; children: ReactNode }) => (
  <span className={cn("inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold", tones[tone])}>{children}</span>
);

/** `section` gives the card the colour and icon of that part of the CRM. */
export function Card({ title, action, children, className, section, tour }: { title?: ReactNode; action?: ReactNode; children: ReactNode; className?: string; section?: string; tour?: string }) {
  const from = section ? sectionOf(section) : undefined, colors = from && sectionColors[from.color], Icon = from?.icon;
  return (
    <section data-tour={tour} className={cn("glass min-w-0 rounded-3xl p-5", colors && "border-t-4", colors?.edge, className)}>
      {(title || action) && (
        <header className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="flex min-w-0 items-center gap-2.5 break-words font-semibold">{Icon && <span aria-hidden className={cn("grid size-8 shrink-0 place-items-center rounded-xl", colors?.solid)}><Icon size={16} /></span>}{title}</h2>
          {action}
        </header>
      )}
      {children}
    </section>
  );
}
export function PageHeader({ title, subtitle, action }: { title: ReactNode; subtitle?: ReactNode; action?: ReactNode }) {
  const section = sectionOf(usePathname()), Icon = section?.icon;
  return (
    <header className="mb-6 flex flex-wrap items-center justify-between gap-3">
      <div className="flex min-w-0 items-center gap-3.5">
        {section && Icon && <span aria-hidden className={cn("grid size-12 shrink-0 place-items-center rounded-2xl", sectionColors[section.color].solid)}><Icon size={22} /></span>}
        <div className="min-w-0">
        <h1 className="break-words text-2xl font-bold tracking-tight sm:text-3xl">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-muted">{subtitle}</p>}
        </div>
      </div>
      {action && <div className="flex flex-wrap gap-2">{action}</div>}
    </header>
  );
}

const field = "mt-1.5 block min-h-10 w-full rounded-2xl border border-navy/20 bg-silk px-4 py-2 text-sm font-normal text-ink outline-none transition placeholder:text-muted/70 focus:border-gold focus:shadow-[0_0_0_4px_rgb(241_169_52/0.25)] disabled:opacity-60";
export function Field({ label, hint, className, children }: { label: string; hint?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <label className={cn("block text-sm font-medium", className)}>
      {label}
      {children}
      {hint && <span className="mt-1 block text-xs font-normal text-muted">{hint}</span>}
    </label>
  );
}
export const Input = ({ className, ...rest }: ComponentProps<"input">) => <input className={cn(field, className)} {...rest} />;
export const Select = ({ className, ...rest }: ComponentProps<"select">) => <select className={cn(field, className)} {...rest} />;
export const Textarea = ({ className, ...rest }: ComponentProps<"textarea">) => <textarea rows={3} className={cn(field, className)} {...rest} />;
export const Checkbox = ({ label, className, ...rest }: ComponentProps<"input"> & { label: ReactNode }) => (
  <label className={cn("flex min-h-10 items-center gap-3 text-sm font-medium", className)}><input type="checkbox" className="size-4 shrink-0 accent-brand" {...rest} /> <span>{label}</span></label>
);
export const Options = ({ of }: { of: Record<string, string> }) => Object.entries(of).map(([key, label]) => <option key={key} value={key}>{label}</option>);
export const SearchBox = ({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) => (
  <span className="relative block min-w-52 flex-1 sm:max-w-xs">
    <Search size={16} aria-hidden className="absolute start-4 top-1/2 -translate-y-1/2 text-muted" />
    <Input type="search" aria-label={label} placeholder={label} value={value} onChange={(e) => onChange(e.target.value)} className="mt-0! ps-10!" />
  </span>
);

export const Alert = ({ children, tone = "red" }: { children: ReactNode; tone?: "red" | "gold" | "blue" }) => (
  <div role={tone === "red" ? "alert" : undefined} className={cn("rounded-2xl px-4 py-2.5 text-sm", tone === "red" ? "bg-red-50 text-red-800" : tones[tone])}>{children}</div>
);
export const Empty = ({ children }: { children: ReactNode }) => <div className="py-8 text-center text-sm text-muted">{children}</div>;
export const PageLoading = () => (
  <div role="status">
    <span className="sr-only">Loading</span>
    <div className="skeleton mb-6 h-10 w-56 rounded-2xl" />
    <div className="mb-5 grid grid-cols-2 gap-4 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <div key={i} className="skeleton h-28 rounded-3xl" />)}</div>
    <div className="grid gap-5 lg:grid-cols-2"><div className="skeleton h-64 rounded-3xl" /><div className="skeleton h-64 rounded-3xl" /></div>
  </div>
);
export const Fact = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="min-w-0"><dt className="text-xs text-muted">{label}</dt><dd className="break-words text-sm font-medium">{children}</dd></div>
);

export const errorText = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong. Please try again.");
/** Runs a change and shows what went wrong, or that it worked. */
export async function attempt(change: () => unknown, done?: string) {
  try { await change(); if (done) toast(done); return true; } catch (e) { toast(errorText(e), true); return false; }
}

export type Values = Record<string, string>;
export function Form({ onSubmit, submitLabel, children, onCancel }: { onSubmit: (values: Values) => unknown; submitLabel: string; children: ReactNode; onCancel?: () => void }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const values = Object.fromEntries([...new FormData(event.currentTarget)].map(([k, v]) => [k, String(v).trim()]));
    setError("");
    setBusy(true);
    try { await onSubmit(values); } catch (e) { setError(errorText(e)); }
    setBusy(false);
  }
  return (
    <form onSubmit={submit} className="space-y-4">
      {children}
      {error && <Alert>{error}</Alert>}
      <div className="flex flex-wrap justify-end gap-2">
        {onCancel && <Button onClick={onCancel}>Cancel</Button>}
        <Button type="submit" variant="primary" disabled={busy}>{busy ? "Please wait…" : submitLabel}</Button>
      </div>
    </form>
  );
}

/** Native dialog: the browser keeps the focus inside and closes on Esc. Render it only while open. */
export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    // Next.js keeps left pages mounted but hidden; a dialog must not stay open there.
    return () => dialog?.close();
  }, []);
  return (
    <dialog ref={ref} aria-label={title} onCancel={(e) => { e.preventDefault(); onClose(); }} className={cn("max-h-[92dvh] max-w-none overflow-y-auto rounded-[1.75rem] bg-silk p-5 text-ink shadow-2xl sm:p-7", wide ? "w-[min(56rem,calc(100vw-1.5rem))]" : "w-[min(40rem,calc(100vw-1.5rem))]")}>
      <header className="mb-5 flex items-center justify-between gap-3">
        <h2 className="min-w-0 break-words text-xl font-bold">{title}</h2>
        <button type="button" onClick={onClose} aria-label="Close" className="grid size-10 shrink-0 place-items-center rounded-full bg-navy/5 hover:bg-gold-soft"><X size={18} /></button>
      </header>
      {children}
    </dialog>
  );
}

export function Segmented<T extends string>({ label, options, value, onChange, disabled }: { label: string; options: readonly (readonly [T, string])[]; value: T; onChange: (value: T) => void; disabled?: boolean }) {
  return (
    <div role="group" aria-label={label} className="inset-panel no-scrollbar inline-flex max-w-full overflow-x-auto rounded-full p-1">
      {options.map(([key, text]) => (
        <button key={key} type="button" disabled={disabled} aria-pressed={value === key} onClick={() => onChange(key)} className={cn("min-h-8 shrink-0 whitespace-nowrap rounded-full px-4 text-sm font-semibold transition disabled:cursor-not-allowed", value === key ? "bg-navy text-silk" : "text-muted enabled:hover:text-ink")}>{text}</button>
      ))}
    </div>
  );
}

const faces = ["from-sky to-sky-dark", "from-teal to-teal-dark", "from-violet to-violet-dark", "from-leaf-dark to-teal-dark", "from-brand to-brand-dark", "from-gold-dark to-brand-dark"];
/** Everyone keeps their own colour. */
export function Avatar({ name, size = "size-10" }: { name: string; size?: string }) {
  const face = faces[[...name].reduce((n, c) => (n * 131 + c.charCodeAt(0)) % 9973, 1) % faces.length];
  const initials = name.split(/\s+/).map((part) => part[0]).slice(0, 2).join("").toUpperCase();
  return <span aria-hidden className={cn("grid shrink-0 place-items-center rounded-full bg-gradient-to-br text-xs font-semibold text-silk shadow-sm", face, size)}>{initials}</span>;
}

type Toast = { id: number; text: string; error: boolean };
let toasts: Toast[] = [];
let nextToast = 1;
const none: Toast[] = [];
const toastListeners = new Set<() => void>();
const setToasts = (next: Toast[]) => { toasts = next; toastListeners.forEach((fn) => fn()); };
export function toast(text: string, error = false) {
  const id = nextToast++;
  setToasts([...toasts, { id, text, error }].slice(-3));
  setTimeout(() => setToasts(toasts.filter((t) => t.id !== id)), error ? 7000 : 3500);
}
export function Toasts() {
  const shown = useSyncExternalStore((fn) => { toastListeners.add(fn); return () => { toastListeners.delete(fn); }; }, () => toasts, () => none);
  return (
    <div aria-live="polite" className="pointer-events-none fixed end-4 top-20 z-50 grid w-[min(22rem,calc(100vw-2rem))] gap-2">
      {shown.map((t) => (
        <p key={t.id} className={cn("flex animate-pop items-center gap-3 rounded-2xl bg-silk px-4 py-3 text-sm font-medium shadow-xl ring-1", t.error ? "text-red-800 ring-red-200" : "ring-navy/10")}>
          {t.error ? <X size={16} className="shrink-0" /> : <Check size={16} className="shrink-0 text-leaf-dark" />}<span className="min-w-0 break-words">{t.text}</span>
        </p>
      ))}
    </div>
  );
}

/** One measure per row. The value stands next to its bar, so nothing depends on hovering. */
export function BarTable({ head, rows }: { head: [string, string]; rows: { label: string; value: number; text: string }[] }) {
  const max = Math.max(...rows.map((r) => r.value), 1);
  return (
    <table className="w-full text-sm">
      <thead className="sr-only"><tr><th>{head[0]}</th><th>{head[1]}</th></tr></thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.label} title={`${r.label}: ${r.text}`} className="hover:bg-gold-soft/60">
            <th scope="row" className="w-px max-w-36 truncate py-2 pe-4 text-start font-normal text-muted">{r.label}</th>
            <td className="py-2">
              <span className="flex items-center gap-3">
                <span className="h-3.5 flex-1"><span className="block h-full rounded-e bg-sky" style={{ width: `${(r.value / max) * 100}%` }} /></span>
                <span className="min-w-14 text-end tabular-nums">{r.text}</span>
              </span>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
