import { connection } from "next/server";
import { loadMonth } from "@/server/attendance";
import { requireUser } from "@/server/auth";
import { toResponse } from "@/server/errors";

export async function GET(req: Request) {
  // Outside the try: the build stops here on purpose, and that must not be logged as an error.
  await connection();
  try { return Response.json(await loadMonth(await requireUser(), new URL(req.url).searchParams.get("month"))); } catch (error) { return toResponse(error); }
}
