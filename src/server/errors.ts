import { ZodError } from "zod";

/** A message the person may read. */
export class ApiError extends Error {
  constructor(public status: number, message: string, public code?: string) { super(message); }
}
export const refuse = (message: string, status = 400): never => { throw new ApiError(status, message); };

export function toResponse(error: unknown): Response {
  if (error instanceof ApiError) return Response.json({ error: error.message, code: error.code }, { status: error.status });
  if (error instanceof ZodError) return Response.json({ error: error.issues[0]?.message ?? "Please check the form" }, { status: 400 });
  console.error("[api]", error);
  return Response.json({ error: "Something went wrong. Please try again." }, { status: 500 });
}

const MAX_BODY = 64 * 1024;
/** Browsers always send Origin with a POST: another website cannot use someone's cookie here. */
export function checkOrigin(req: Request) {
  const origin = req.headers.get("origin");
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  if (!origin || !URL.canParse(origin) || new URL(origin).host !== host) refuse("Request origin is not allowed", 403);
}
export async function readJson(req: Request): Promise<unknown> {
  checkOrigin(req);
  const text = await req.text();
  if (text.length > MAX_BODY) refuse("That request is too large", 413);
  // PostgreSQL cannot store the zero character.
  if (text.includes("\\u0000")) refuse("Invalid request");
  try { return JSON.parse(text || "{}"); } catch { return refuse("Invalid request"); }
}
