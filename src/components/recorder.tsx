"use client";
import { useEffect, useRef, useState } from "react";
import { Mic, Square } from "lucide-react";
import { Alert, Button, errorText } from "./ui";

const MAX_SECONDS = 90;
/** Records one voice message with the microphone and hands it over. */
export function Recorder({ onDone }: { onDone: (sound: Blob) => Promise<unknown> }) {
  const [state, setState] = useState<"ready" | "recording" | "sending">("ready");
  const [passed, setPassed] = useState(0);
  const [error, setError] = useState("");
  const recorder = useRef<MediaRecorder | null>(null);
  const cancelled = useRef(false);
  useEffect(() => { cancelled.current = false; return () => { cancelled.current = true; if (recorder.current?.state === "recording") recorder.current.stop(); }; }, []);
  useEffect(() => {
    if (state !== "recording") return;
    const began = Date.now();
    const tick = setInterval(() => { const s = Math.floor((Date.now() - began) / 1000); setPassed(s); if (s >= MAX_SECONDS && recorder.current?.state === "recording") recorder.current.stop(); }, 250);
    return () => clearInterval(tick);
  }, [state]);
  const start = async () => {
    setError("");
    let stream: MediaStream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch { return setError("The microphone is not available. Allow it in your browser and try again."); }
    const stop = () => stream.getTracks().forEach((t) => t.stop());
    if (cancelled.current) return stop();
    const parts: Blob[] = [], r = new MediaRecorder(stream, { audioBitsPerSecond: 32_000 });
    recorder.current = r;
    r.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
    r.onstop = async () => {
      stop();
      if (cancelled.current) return;
      setState("sending");
      try { await onDone(new Blob(parts, { type: r.mimeType || "audio/webm" })); } catch (e) { setError(errorText(e)); setState("ready"); }
    };
    setPassed(0);
    r.start();
    setState("recording");
  };
  return (
    <div className="space-y-3">
      {error && <Alert>{error}</Alert>}
      {state === "recording"
        ? <Button variant="dark" onClick={() => recorder.current?.stop()}><Square size={15} /> Stop and send ({passed} s)</Button>
        : <Button disabled={state === "sending"} onClick={start}><Mic size={16} /> {state === "sending" ? "Sending…" : "Record a voice message"}</Button>}
    </div>
  );
}
