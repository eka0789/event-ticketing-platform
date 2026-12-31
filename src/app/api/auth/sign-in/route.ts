import { NextResponse } from "next/server";
import { z } from "zod";
import { AuthError, signIn } from "@/lib/auth";
import { setSessionCookie } from "@/lib/session";
import { apiError, crossOriginRejected, readJson } from "@/lib/http";
import { checkRateLimitAsync, clientIp } from "@/lib/rate-limit";

const Schema = z.object({ email: z.string().max(200), password: z.string().min(1).max(200) });

export async function POST(req: Request) {
  const cross = crossOriginRejected(req);
  if (cross) return cross;
  const parsed = Schema.safeParse(await readJson(req));
  if (!parsed.success) return apiError(422, "INVALID_INPUT", "Email dan kata sandi wajib diisi");

  const ip = clientIp(req);
  const emailKey = parsed.data.email.trim().toLowerCase();
  const limit = await checkRateLimitAsync(`sign-in:${ip}:${emailKey}`, { limit: 15, windowMs: 5 * 60_000 });
  if (!limit.ok) {
    return NextResponse.json(
      { error: { code: "RATE_LIMITED", message: "Terlalu banyak percobaan masuk. Coba lagi nanti." } },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSec) } }
    );
  }

  try {
    const result = signIn(parsed.data);
    await setSessionCookie(result.token, result.expiresAt);
    return NextResponse.json({ user: result.user });
  } catch (err) {
    if (err instanceof AuthError) return apiError(err.status, "INVALID_CREDENTIALS", err.message);
    return apiError(500, "SERVER_ERROR", "Masuk gagal");
  }
}
