import { z } from "zod";
import { limit, setCookie, signIn } from "@/server/auth";
import { readJson, toResponse } from "@/server/errors";

const input = z.object({ email: z.string().trim().toLowerCase().min(1, "Enter your email").max(150), password: z.string().min(1, "Enter your password").max(200) });

export async function POST(req: Request) {
  try {
    const { email, password } = input.parse(await readJson(req));
    // The last address is the one our own host added; earlier ones can be made up.
    const ip = req.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() ?? "local";
    await limit(`ip:${ip}`, 60, 15);
    await limit(`login:${email}`, 10, 15);
    const { token, expiresAt } = await signIn(email, password);
    await setCookie(token, expiresAt);
    return Response.json({ ok: true });
  } catch (error) { return toResponse(error); }
}
