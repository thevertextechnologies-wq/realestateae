import { cn } from "@/lib/format";

export const variants = {
  primary: "bg-brand text-silk enabled:hover:bg-brand-dark",
  plain: "border border-navy/12 bg-silk text-ink enabled:hover:border-gold enabled:hover:bg-gold-soft",
  dark: "bg-navy text-silk enabled:hover:bg-navy-deep",
  gold: "bg-gold text-navy-deep enabled:hover:bg-gold-soft",
  green: "bg-leaf-dark text-silk enabled:hover:bg-teal-dark",
  danger: "border border-red-200 bg-silk text-red-700 enabled:hover:bg-red-50",
};
export const buttonClass = (variant: keyof typeof variants = "plain", className?: string) =>
  cn("inline-flex min-h-10 items-center justify-center gap-2 whitespace-nowrap rounded-full px-4 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-50", variants[variant], className);
