import { NextResponse } from "next/server";
import { z } from "zod";
import { AdminError, createCoupon, listCoupons, updateCoupon } from "@/lib/admin";
import { getDb } from "@/lib/db";
import { isPlatformAdmin } from "@/lib/rbac";
import { currentUser } from "@/lib/session";
import { apiError, crossOriginRejected, readJson } from "@/lib/http";

export const dynamic = "force-dynamic";

const CreateSchema = z.object({
  code: z.string().min(3).max(24),
  kind: z.enum(["percent", "fixed"]),
  value: z.number().int().min(1),
  maxDiscount: z.number().int().min(1).nullable().optional(),
  maxRedemptions: z.number().int().min(1).nullable().optional(),
  expiresAt: z.string().nullable().optional(),
});

const PatchSchema = z.object({
  code: z.string().min(3).max(24),
  active: z.boolean(),
});

export async function GET() {
  const user = await currentUser();
  if (!user) return apiError(401, "UNAUTHENTICATED", "Silakan masuk terlebih dahulu");
  const db = getDb();
  if (!isPlatformAdmin(db, user.id)) {
    return apiError(403, "FORBIDDEN", "Hanya admin platform yang dapat melihat kupon");
  }
  return NextResponse.json({ coupons: listCoupons(db) }, { headers: { "Cache-Control": "no-store, private" } });
}

export async function POST(req: Request) {
  const cross = crossOriginRejected(req);
  if (cross) return cross;
  const user = await currentUser();
  if (!user) return apiError(401, "UNAUTHENTICATED", "Silakan masuk terlebih dahulu");
  const db = getDb();
  if (!isPlatformAdmin(db, user.id)) {
    return apiError(403, "FORBIDDEN", "Hanya admin platform yang dapat membuat kupon");
  }
  const parsed = CreateSchema.safeParse(await readJson(req));
  if (!parsed.success) return apiError(422, "INVALID_INPUT", "Data kupon tidak valid");
  try {
    const coupon = createCoupon(db, user.id, parsed.data);
    return NextResponse.json({ coupon }, { status: 201 });
  } catch (err) {
    if (err instanceof AdminError) return apiError(err.status, "COUPON_CREATE_FAILED", err.message);
    return apiError(500, "SERVER_ERROR", "Gagal membuat kupon");
  }
}

export async function PATCH(req: Request) {
  const cross = crossOriginRejected(req);
  if (cross) return cross;
  const user = await currentUser();
  if (!user) return apiError(401, "UNAUTHENTICATED", "Silakan masuk terlebih dahulu");
  const db = getDb();
  if (!isPlatformAdmin(db, user.id)) {
    return apiError(403, "FORBIDDEN", "Hanya admin platform yang dapat mengubah kupon");
  }
  const parsed = PatchSchema.safeParse(await readJson(req));
  if (!parsed.success) return apiError(422, "INVALID_INPUT", "Data kupon tidak valid");
  try {
    const coupon = updateCoupon(db, user.id, parsed.data);
    return NextResponse.json({ coupon });
  } catch (err) {
    if (err instanceof AdminError) return apiError(err.status, "COUPON_UPDATE_FAILED", err.message);
    return apiError(500, "SERVER_ERROR", "Gagal memperbarui kupon");
  }
}
