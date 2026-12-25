import { requireUser } from "@/server/auth";
import { toResponse } from "@/server/errors";
import { loadVoice } from "@/server/state";

export async function GET(_: Request, { params }: RouteContext<"/api/voice/[id]">) {
  try {
    const { mime, data } = await loadVoice(await requireUser(), (await params).id);
    return new Response(data, { headers: { "content-type": mime, "x-content-type-options": "nosniff", "cache-control": "private, max-age=3600" } });
  } catch (error) { return toResponse(error); }
}
