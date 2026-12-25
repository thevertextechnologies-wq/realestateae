import { connection } from "next/server";
import { loadAiLog } from "@/server/ai-log";
import { requireUser } from "@/server/auth";
import { toResponse } from "@/server/errors";

export async function GET(req: Request) {
  // Outside the try: the build stops here on purpose, and that must not be logged as an error.
  await connection();
  try {
    const before = Number(new URL(req.url).searchParams.get("before"));
    return Response.json(await loadAiLog(await requireUser(), before > 0 && before < 1e14 ? before : undefined));
  } catch (error) { return toResponse(error); }
}
