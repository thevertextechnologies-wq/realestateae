/** Turns a WhatsApp message into what the CRM keeps. Pictures and files stay on the phone. */
import type { WAMessageContent } from "baileys";

type Content = { body: string; voice?: { mime: string; seconds: number } };
/** Null for things that are not a message to read, such as reactions and edits. */
export function contentOf(m: WAMessageContent | null | undefined): Content | null {
  if (!m) return null;
  const say = (kind: string, more?: string | null) => ({ body: `${kind}${more?.trim() ? `: ${more.trim()}` : " (see the phone)"}`.slice(0, 4000) });
  const text = m.conversation || m.extendedTextMessage?.text;
  if (text?.trim()) return { body: text.trim().slice(0, 4000) };
  if (m.audioMessage) return { body: "Voice message", voice: { mime: /^audio\/[\w;=., -]+$/.test(m.audioMessage.mimetype ?? "") ? m.audioMessage.mimetype! : "audio/ogg; codecs=opus", seconds: m.audioMessage.seconds ?? 0 } };
  if (m.imageMessage) return say("Photo", m.imageMessage.caption);
  if (m.videoMessage) return say("Video", m.videoMessage.caption);
  if (m.documentMessage) return say("File", m.documentMessage.caption || m.documentMessage.fileName);
  if (m.locationMessage) return say("Location", [m.locationMessage.name, m.locationMessage.address].filter(Boolean).join(", "));
  if (m.liveLocationMessage) return say("Live location");
  if (m.contactMessage || m.contactsArrayMessage) return say("Contact", m.contactMessage?.displayName);
  if (m.stickerMessage) return { body: "Sticker" };
  return null;
}
/** The length of an Ogg Opus sound: its last page counts the samples, 48,000 a second. */
export function opusSeconds(data: Uint8Array) {
  const b = Buffer.from(data), page = b.lastIndexOf("OggS");
  return page < 0 || page + 14 > b.length ? 1 : Math.max(1, Math.round(Number(b.readBigUInt64LE(page + 6)) / 48_000));
}
