import { NextResponse } from "next/server";
import { z } from "zod";
import { CheckoutError, getOrder, latestPayment, settlePaid } from "@/lib/commerce";
import { ticketsForOrder } from "@/lib/tickets";
import { currentUser } from "@/lib/session";
import { demoRouteUnavailable } from "@/lib/demo-guard";
import { getDb } from "@/lib/db";
import { apiError, crossOriginRejected, readJson } from "@/lib/http";

/** Local demo confirmation for manual payments only; disabled in production.
 *  Production orders are marked paid exclusively by verified provider webhooks
 *  (/api/webhooks/*) or by a platform admin confirming a manual transfer. */
export async function POST(req: Request) {
  const unavailable = demoRouteUnavailable();
  if (unavailable) return unavailable;
  const cross = crossOriginRejected(req);
  if (cross) return cross;
  const user = await currentUser();
  if (!user) return apiError(401, "UNAUTHENTICATED", "Silakan masuk terlebih dahulu");
  const parsed = z.object({ orderId: z.string().min(3).max(60) }).safeParse(await readJson(req));
  if (!parsed.success) return apiError(422, "INVALID_INPUT", "Order tidak valid");
  const db = getDb();
  try {
    const order = db.tx(() => {
      const row = db.get<{ user_id: string; status: string }>("select user_id, status from orders where id = ?", parsed.data.orderId);
      if (!row || row.user_id !== user.id) throw new CheckoutError("Order tidak ditemukan", 404);
      if (row.status !== "awaiting_payment") throw new CheckoutError(`Order berstatus ${row.status}, tidak menunggu pembayaran`);
      const pay = latestPayment(db, parsed.data.orderId);
      if (!pay || pay.provider !== "manual") throw new CheckoutError("Simulasi hanya tersedia untuk pembayaran manual");
      const settled = settlePaid(db, parsed.data.orderId, { provider: "manual", providerRef: pay.providerRef, amount: pay.amount, actorUserId: user.id, actorRole: "customer_demo" });
      if (settled.outcome === "late_paid") {
        throw new CheckoutError("Batas waktu pembayaran order telah lewat; dana dicatat sebagai late_paid untuk rekonsiliasi", 409);
      }
      return settled.order;
    });
    return NextResponse.json({ order: { ...getOrder(db, order.id)!, tickets: ticketsForOrder(order.id) } });
  } catch (err) {
    if (err instanceof CheckoutError) return apiError(err.status, err.status === 404 ? "NOT_FOUND" : "PAYMENT_FAILED", err.message);
    return apiError(500, "SERVER_ERROR", "Pembayaran gagal");
  }
}
