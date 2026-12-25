import { connection } from "next/server";
import { requireUser } from "@/server/auth";
import { toResponse } from "@/server/errors";
import { loadState } from "@/server/state";

export async function GET() {
  // Outside the try: the build stops here on purpose, and that must not be logged as an error.
  await connection();
  try { return Response.json(await loadState(await requireUser())); } catch (error) { return toResponse(error); }
}
