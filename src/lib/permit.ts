export type PermitState = "MISSING" | "EXPIRED" | "EXPIRING" | "VALID";
/** An advert needs a Trakheesi permit that has not expired. */
export const permitState = (l: { permitNumber: string; permitExpiry: string | null }, today: string, warnDays: number): PermitState =>
  !l.permitNumber || !l.permitExpiry ? "MISSING" : l.permitExpiry < today ? "EXPIRED" : (Date.parse(l.permitExpiry) - Date.parse(today)) / 86_400_000 <= warnDays ? "EXPIRING" : "VALID";
