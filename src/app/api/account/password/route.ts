import { NextResponse } from "next/server";
import { z } from "zod";
import { AccountError, changeAccountPassword } from "@/lib/account";
import { getDb } from "@/lib/db";
import { checkRateLimitAsync, clientIp } from "@/lib/rate-limit";
import { currentSessionToken, currentUser } from "@/lib/session";
import { apiError, crossOriginRejected, readJson } from "@/lib/http";

const Schema = z.object({
  currentPassword: z.string().min(1).max(200),
  newPassword: z.string().min(8).max(200),
});

export async function POST(req: Request) {
  const cross = crossOriginRejected(req);
  if (cross) return cross;
  const user = await currentUser();
  if (!user) return apiError(401, "UNAUTHENTICATED", "Silakan masuk terlebih dahulu");

  const limit = await checkRateLimitAsync(`pw-change:${user.id}:${clientIp(req)}`, {
    limit: 10,
    windowMs: 15 * 60_000,
  });
  if (!limit.ok) {
    return NextResponse.json(
      { error: { code: "RATE_LIMITED", message: "Terlalu banyak percobaan ubah kata sandi. Coba lagi nanti." } },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSec) } },
    );
  }

  const parsed = Schema.safeParse(await readJson(req));
  if (!parsed.success) return apiError(422, "INVALID_INPUT", "Data kata sandi tidak valid");
  try {
    const token = await currentSessionToken();
    const res = changeAccountPassword(getDb(), user.id, {
      ...parsed.data,
      currentToken: token,
    });
    return NextResponse.json(res, { headers: { "Cache-Control": "no-store, private" } });
  } catch (err) {
    if (err instanceof AccountError) return apiError(err.status, "PASSWORD_CHANGE_FAILED", err.message);
    return apiError(500, "SERVER_ERROR", "Gagal mengubah kata sandi");
  }
}
