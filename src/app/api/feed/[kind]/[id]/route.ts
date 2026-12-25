import { requireUser } from "@/server/auth";
import { toResponse } from "@/server/errors";
import { loadFeed } from "@/server/workspace";

export async function GET(_: Request, { params }: RouteContext<"/api/feed/[kind]/[id]">) {
  try { const { kind, id } = await params; return Response.json(await loadFeed(await requireUser(), kind, id)); } catch (error) { return toResponse(error); }
}
