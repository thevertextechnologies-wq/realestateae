/** Hears and speaks voice messages through ElevenLabs, with the voices that are free to use. */
import { languageCodes } from "@/lib/config";
import type { Run } from "./ai-log";

const API = "https://api.elevenlabs.io/v1";
export const voiceReady = () => !!process.env.ELEVENLABS_API_KEY;
export const VOICES: Record<string, string> = { "Calm female": "EXAVITQu4vr4xnSDxMaL", "Warm male": "JBFqnCBsd6RMkjVDRZzb", "Clear female": "Xb7hH8MSUJpSbSDYk0k2", "Deep male": "nPczCjzI2devNBz1zQrb" };
const why = async (res: Response) => { const d = (await res.json().catch(() => null)) as { detail?: { message?: string } } | null; return { status: res.status, problem: d?.detail?.message?.slice(0, 300) ?? "error" }; };

/** The free plan allows only a few requests at the same time, so a refused one is tried again. */
async function send(url: string, init: () => RequestInit) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, { method: "POST", signal: AbortSignal.timeout(25_000), ...init() });
    if (res.status !== 429 || attempt === 2) return res;
    await new Promise((done) => setTimeout(done, 1500 * (attempt + 1)));
  }
}

/** The words of a voice message, or null when it could not be understood. */
export async function listen(sound: Uint8Array<ArrayBuffer>, mime: string, run: Run, expected: string): Promise<string | null> {
  const hear = async (code?: string) => {
    const began = Date.now(), step = { type: "HEARING", name: "scribe_v2" } as const;
    try {
      const res = await send(`${API}/speech-to-text`, () => {
        const form = new FormData();
        form.set("model_id", "scribe_v2");
        form.set("tag_audio_events", "false");
        if (code) form.set("language_code", code);
        form.set("file", new Blob([sound], { type: mime }), "voice");
        return { headers: { "xi-api-key": process.env.ELEVENLABS_API_KEY! }, body: form };
      });
      if (!res.ok) { await run.step({ ...step, ok: false, ms: Date.now() - began, output: await why(res) }); return null; }
      const { text = "", language_code: language = "" } = (await res.json()) as { text?: string; language_code?: string };
      await run.step({ ...step, ok: !!text.trim(), ms: Date.now() - began, input: { bytes: sound.length, ...(code ? { language: code } : {}) }, output: { language, letters: text.trim().length } });
      return { text: text.trim().slice(0, 2000), language };
    } catch { await run.step({ ...step, ok: false, ms: Date.now() - began, output: { problem: "no answer in time" } }); return null; }
  };
  const first = await hear();
  // Urdu is often taken for Hindi, and Pashto for something far away. The client's profile then decides.
  const own = languageCodes[expected];
  const doubtful = first && own && own !== "eng" && first.language !== own && (!Object.values(languageCodes).includes(first.language) || (own === "urd" && first.language === "hin"));
  return ((doubtful && (await hear(own))?.text) || first?.text) || null;
}

/** A voice message in the format WhatsApp uses (Ogg Opus), or null. */
export async function speak(text: string, voice: string, run?: Run): Promise<{ mime: string; data: Uint8Array<ArrayBuffer> } | null> {
  const began = Date.now();
  // The fast model does not know Urdu, Persian, Pashto, Malayalam, Bengali and Punjabi. The first three have letters that Arabic does not.
  const model = /[\u0679\u067E\u0686\u0688\u0691\u0698\u06A9\u06AF\u06BA\u06BE\u06C1\u06CC\u06D2\u067C\u0685\u0689\u0693\u069A\u06D0\u06CD]|[\u0980-\u09FF\u0A00-\u0A7F\u0D00-\u0D7F]/.test(text) ? "eleven_v3" : "eleven_flash_v2_5";
  try {
    const res = await send(`${API}/text-to-speech/${VOICES[voice] ?? VOICES["Calm female"]}?output_format=opus_48000_32`, () => ({ headers: { "xi-api-key": process.env.ELEVENLABS_API_KEY!, "content-type": "application/json" }, body: JSON.stringify({ text: text.slice(0, 1000), model_id: model }) }));
    if (!res.ok) { const output = await why(res); console.warn("[voice]", output); await run?.step({ type: "SPEECH", name: model, ok: false, ms: Date.now() - began, output }); return null; }
    const data = new Uint8Array(await res.arrayBuffer());
    await run?.step({ type: "SPEECH", name: model, ms: Date.now() - began, input: { voice, letters: text.length }, output: { bytes: data.length, credits: Number(res.headers.get("character-cost")) || undefined } });
    return { mime: "audio/ogg; codecs=opus", data };
  } catch { await run?.step({ type: "SPEECH", name: model, ok: false, ms: Date.now() - began, output: { problem: "no answer in time" } }); return null; }
}
