import { signOut } from "@/server/auth";
import { readJson, toResponse } from "@/server/errors";

export async function POST(req: Request) {
  try { await readJson(req); await signOut(); return Response.json({ ok: true }); } catch (error) { return toResponse(error); }
}
