/** Where someone is, and how far from an office. Used by the browser and the server; only the server decides. */
import type { Office } from "./types";

export type Position = { latitude: number; longitude: number; /** Metres, as the device says. */ accuracy: number };
/** Worse than this says nothing about being at an office. */
export const MAX_ACCURACY = 150;
/** GPS is rarely exact, so this much is allowed on top of the radius, and no more. */
const ALLOWANCE = 30;

export function distance(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }) {
  const rad = Math.PI / 180;
  const h = Math.sin(((b.latitude - a.latitude) * rad) / 2) ** 2 + Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin(((b.longitude - a.longitude) * rad) / 2) ** 2;
  return Math.round(2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h))));
}
type Spot = Pick<Office, "name" | "latitude" | "longitude" | "radiusM">;
/** The office someone is at, or else the nearest one. */
export function nearest<T extends Spot>(offices: T[], at: Position) {
  const all = offices.map((office) => { const away = distance(at, office); return { office, away, inside: away <= office.radiusM + Math.min(at.accuracy, ALLOWANCE) }; });
  return all.sort((a, b) => Number(b.inside) - Number(a.inside) || a.away - b.away)[0];
}
export const metres = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${m} m`);
export const mapLink = (p: { latitude: number; longitude: number }) => `https://www.google.com/maps?q=${p.latitude},${p.longitude}`;
