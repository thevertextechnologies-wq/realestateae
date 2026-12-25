import { after } from "next/server";
import { testOnly } from "@/server/action-kit";
import { answerClient, receive, VOICE } from "@/server/answer";
import { limit, requireUser } from "@/server/auth";
import { db } from "@/server/db";
import { checkOrigin, refuse, toResponse } from "@/server/errors";

export const maxDuration = 200;
const MAX_BYTES = 3 * 1024 * 1024;

/** Test mode: plays a client who sends a voice message. */
export async function POST(req: Request, { params }: RouteContext<"/api/chats/[id]/voice">) {
  try {
    checkOrigin(req);
    const me = await requireUser(), { id } = await params;
    const mime = req.headers.get("content-type") ?? "";
    if (!/^audio\/(webm|ogg|mp4|mpeg|wav|aac)\b[\w;=., -]*$/.test(mime)) refuse("This sound format is not supported");
    if (Number(req.headers.get("content-length") ?? 0) > MAX_BYTES) refuse("The voice message is too long", 413);
    const data = new Uint8Array(await req.arrayBuffer());
    if (data.length > MAX_BYTES) refuse("The voice message is too long", 413);
    if (data.length < 500) refuse("The voice message is empty");
    testOnly(me);
    if (!(await db.chat.findFirst({ where: { id, companyId: me.companyId, userId: me.id } }))) refuse("This chat was not found", 404);
    // The free ElevenLabs credits are for the whole month.
    await limit(`voice:${me.companyId}`, 60, 1440);
    const messageId = await db.$transaction((tx) => receive(tx, id, VOICE, { mime, data }));
    after(() => answerClient(id, messageId));
    return Response.json({ ok: true });
  } catch (error) { return toResponse(error); }
}
