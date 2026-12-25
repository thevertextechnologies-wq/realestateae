import { after } from "next/server";
import { runAction } from "@/server/actions";
import { requireUser } from "@/server/auth";
import { readJson, toResponse } from "@/server/errors";
import { loadState } from "@/server/state";

// The AI may need most of this after the answer is already sent.
export const maxDuration = 180;

export async function POST(req: Request, { params }: RouteContext<"/api/actions/[name]">) {
  try {
    const body = await readJson(req);
    const me = await requireUser();
    const result = await runAction(me, (await params).name, body, after);
    return Response.json({ result, state: await loadState(await requireUser()) });
  } catch (error) { return toResponse(error); }
}
