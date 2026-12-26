import { NextResponse } from "next/server";
import { cancelUnpaidOrder, CheckoutError } from "@/lib/commerce";
import { getDb } from "@/lib/db";
import { currentUser } from "@/lib/session";
import { apiError, crossOriginRejected } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function POST(
  req: Request,
  context: { params: Promise<{ orderId: string }> },
) {
  const cross = crossOriginRejected(req);
  if (cross) return cross;
  const user = await currentUser();
  if (!user) return apiError(401, "UNAUTHENTICATED", "Silakan masuk terlebih dahulu");

  const { orderId } = await context.params;
  if (!orderId || orderId.length > 80) {
    return apiError(422, "INVALID_INPUT", "ID order tidak valid");
  }

  const db = getDb();
  const row = db.get<{ user_id: string }>("select user_id from orders where id = ?", orderId);
  if (!row || row.user_id !== user.id) {
    return apiError(404, "NOT_FOUND", "Order tidak ditemukan");
  }

  try {
    const order = cancelUnpaidOrder(db, orderId, user.id);
    return NextResponse.json({ order }, { headers: { "Cache-Control": "no-store, private" } });
  } catch (err) {
    if (err instanceof CheckoutError) return apiError(err.status, "CANCEL_FAILED", err.message);
    return apiError(500, "SERVER_ERROR", "Gagal membatalkan order");
  }
}
