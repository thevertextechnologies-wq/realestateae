const ZONE = "Asia/Dubai";
export const cn = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(" ");
export const money = (n: number) => `AED ${Math.round(n).toLocaleString("en-US")}`;
/** 2450000 → AED 2.45M */
export const shortMoney = (n: number) =>
  n >= 1_000_000 ? `AED ${(n / 1_000_000).toLocaleString("en-US", { maximumFractionDigits: 2 })}M` : n >= 10_000 ? `AED ${Math.round(n / 1000)}K` : money(n);
/** Calendar day in Dubai, YYYY-MM-DD. */
export const isoDay = (at: number) => new Intl.DateTimeFormat("en-CA", { timeZone: ZONE }).format(at);
export const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
export const day = (value: string | null) =>
  value ? new Date(`${value}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "–";
export const weekday = (value: string) => new Date(`${value}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
export const time = (at: number) => new Date(at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: ZONE });
export const dateTime = (at: number) => new Date(at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: ZONE });
/** Date and time fields hold Dubai time (UTC+4, no summer time). */
export const fromDubai = (date: string, clock: string) => Date.parse(`${date}T${clock}:00+04:00`);
export const ago = (at: number, now: number) => {
  const minutes = Math.max(0, Math.floor((now - at) / 60_000));
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)} h`;
  return `${Math.floor(minutes / 1440)} d`;
};
/** 545 → 9 h 5 min */
export const duration = (minutes: number) => (minutes >= 60 ? `${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${minutes % 60} min` : ""}` : `${minutes} min`);
export const callLength = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
export const bedsLabel = (n: number) => (n === 0 ? "Studio" : `${n} bed`);
export const percent = (part: number, whole: number) => (whole ? Math.round((part / whole) * 100) : 0);
