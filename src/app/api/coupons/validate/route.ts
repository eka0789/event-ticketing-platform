import { NextResponse } from "next/server";
import { z } from "zod";
import { CheckoutError, previewCouponPricing } from "@/lib/commerce";
import { checkRateLimitAsync, clientIp } from "@/lib/rate-limit";
import { currentUser } from "@/lib/session";
import { apiError, crossOriginRejected, readJson } from "@/lib/http";

const Schema = z.object({
  couponCode: z.string().max(30).optional().nullable(),
  items: z
    .array(
      z.object({
        kind: z.enum(["ticket", "product"]),
        refId: z.string().min(1).max(80),
        qty: z.number().int().min(1).max(10),
      }),
    )
    .min(1)
    .max(20),
});

export async function POST(req: Request) {
  const cross = crossOriginRejected(req);
  if (cross) return cross;
  const user = await currentUser();
  if (!user) return apiError(401, "UNAUTHENTICATED", "Silakan masuk terlebih dahulu");

  const rl = await checkRateLimitAsync(`coupon:${user.id}:${clientIp(req)}`, { limit: 30, windowMs: 60_000 });
  if (!rl.ok) {
    return NextResponse.json(
      { error: { code: "RATE_LIMITED", message: "Terlalu banyak percobaan validasi kupon. Coba lagi sebentar." } },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } },
    );
  }

  const parsed = Schema.safeParse(await readJson(req));
  if (!parsed.success) return apiError(422, "INVALID_INPUT", "Format item atau kupon tidak valid");

  try {
    const pricing = previewCouponPricing({
      items: parsed.data.items,
      couponCode: parsed.data.couponCode ?? undefined,
    });
    return NextResponse.json({ pricing }, { headers: { "Cache-Control": "no-store, private" } });
  } catch (err) {
    if (err instanceof CheckoutError) return apiError(err.status, "COUPON_INVALID", err.message);
    return apiError(500, "SERVER_ERROR", "Gagal memvalidasi kupon");
  }
}
