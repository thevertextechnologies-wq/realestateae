import { requireUser } from "@/server/auth";
import { toResponse } from "@/server/errors";
import { loadMessages } from "@/server/state";

export async function GET(_: Request, { params }: RouteContext<"/api/chats/[id]">) {
  try { return Response.json(await loadMessages(await requireUser(), (await params).id)); } catch (error) { return toResponse(error); }
}
