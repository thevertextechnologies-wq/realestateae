import { z } from "zod";
import { changePassword, passwordSchema, requireUser } from "@/server/auth";
import { readJson, toResponse } from "@/server/errors";

const input = z.object({ current: z.string().min(1, "Enter your current password").max(200), next: passwordSchema });

export async function POST(req: Request) {
  try {
    const body = await readJson(req);
    const me = await requireUser(true);
    const { current, next } = input.parse(body);
    await changePassword(me, current, next);
    return Response.json({ ok: true });
  } catch (error) { return toResponse(error); }
}
