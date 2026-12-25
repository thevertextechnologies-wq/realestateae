"use client";
import type { Position } from "./place";

const reasons: Record<number, string> = {
  1: "Location is blocked. Allow it for this site in your browser, then try again.",
  2: "Your place could not be found. Turn on location on this device and try again.",
  3: "Finding your place took too long. Go near a window and try again.",
};
/** Follows the device. The first position is often rough and gets better within seconds. Returns how to stop. */
export function follow(onPosition: (p: Position) => void, onError: (e: Error) => void) {
  if (!navigator.geolocation) { onError(new Error("This browser cannot share your place.")); return () => {}; }
  const watch = navigator.geolocation.watchPosition(({ coords }) => onPosition({ latitude: coords.latitude, longitude: coords.longitude, accuracy: coords.accuracy }), (e) => onError(new Error(reasons[e.code] ?? reasons[2])), { enableHighAccuracy: true, timeout: 20_000, maximumAge: 0 });
  return () => navigator.geolocation.clearWatch(watch);
}
/** The best position of the next few seconds. */
export const here = () => new Promise<Position>((done, fail) => {
  let best: Position | null = null, stop = () => {};
  const end = () => { clearTimeout(timer); stop(); };
  const timer = setTimeout(() => { if (best) { end(); done(best); } }, 8000);
  stop = follow((p) => {
    if (!best || p.accuracy < best.accuracy) best = p;
    if (best.accuracy <= 25) { end(); done(best); }
  }, (e) => { end(); if (best) done(best); else fail(e); });
});
