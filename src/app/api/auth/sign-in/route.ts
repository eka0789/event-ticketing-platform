import { NextResponse } from "next/server";
import { z } from "zod";
import { AuthError, signIn } from "@/lib/auth";
import { setSessionCookie } from "@/lib/session";
import { apiError, crossOriginRejected, readJson } from "@/lib/http";

const Schema = z.object({ email: z.string().max(200), password: z.string().min(1).max(200) });

export async function POST(req: Request) {
  const cross = crossOriginRejected(req);
  if (cross) return cross;
  const parsed = Schema.safeParse(await readJson(req));
  if (!parsed.success) return apiError(422, "INVALID_INPUT", "Email dan kata sandi wajib diisi");
  try {
    const result = signIn(parsed.data);
    await setSessionCookie(result.token, result.expiresAt);
    return NextResponse.json({ user: result.user });
  } catch (err) {
    if (err instanceof AuthError) return apiError(err.status, "INVALID_CREDENTIALS", err.message);
    return apiError(500, "SERVER_ERROR", "Masuk gagal");
  }
}
