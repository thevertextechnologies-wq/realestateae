import { loadAiRun } from "@/server/ai-log";
import { requireUser } from "@/server/auth";
import { toResponse } from "@/server/errors";

export async function GET(_: Request, { params }: RouteContext<"/api/ai-log/[id]">) {
  try { return Response.json(await loadAiRun(await requireUser(), (await params).id)); } catch (error) { return toResponse(error); }
}
