import { NextResponse } from "next/server";
import { z } from "zod";
import { AuthError, signUp } from "@/lib/auth";
import { setSessionCookie } from "@/lib/session";
import { apiError, crossOriginRejected, readJson } from "@/lib/http";
import { checkRateLimitAsync, clientIp } from "@/lib/rate-limit";

const Schema = z.object({
  email: z.string().max(200),
  name: z.string().max(120),
  password: z.string().min(1).max(200),
  organizer: z.boolean().optional(),
});

export async function POST(req: Request) {
  const cross = crossOriginRejected(req);
  if (cross) return cross;

  const limit = await checkRateLimitAsync(`sign-up:${clientIp(req)}`, { limit: 10, windowMs: 10 * 60_000 });
  if (!limit.ok) {
    return NextResponse.json(
      { error: { code: "RATE_LIMITED", message: "Terlalu banyak percobaan pendaftaran. Coba lagi nanti." } },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSec) } }
    );
  }

  const parsed = Schema.safeParse(await readJson(req));
  if (!parsed.success) return apiError(422, "INVALID_INPUT", "Data pendaftaran tidak valid");
  try {
    const result = signUp(parsed.data);
    await setSessionCookie(result.token, result.expiresAt);
    return NextResponse.json({ user: result.user }, { status: 201 });
  } catch (err) {
    if (err instanceof AuthError) return apiError(err.status, err.status === 409 ? "EMAIL_TAKEN" : "INVALID_INPUT", err.message);
    return apiError(500, "SERVER_ERROR", "Pendaftaran gagal");
  }
}
