import { NextResponse } from "next/server";
import { z } from "zod";
import { CheckoutError } from "@/lib/commerce";
import { confirmManualPayment } from "@/lib/payments";
import { ticketsForOrder } from "@/lib/tickets";
import { currentUser } from "@/lib/session";
import { getDb } from "@/lib/db";
import { isPlatformAdmin } from "@/lib/rbac";
import { apiError, crossOriginRejected, readJson } from "@/lib/http";

const Schema = z.object({ orderId: z.string().min(3).max(60) });

/** Platform-admin reconciliation of a manual bank/VA transfer. */
export async function POST(req: Request) {
  const cross = crossOriginRejected(req);
  if (cross) return cross;
  const user = await currentUser();
  if (!user) return apiError(401, "UNAUTHENTICATED", "Silakan masuk terlebih dahulu");
  if (!isPlatformAdmin(getDb(), user.id)) return apiError(403, "FORBIDDEN", "Hanya admin platform yang dapat mengonfirmasi transfer manual");
  const parsed = Schema.safeParse(await readJson(req));
  if (!parsed.success) return apiError(422, "INVALID_INPUT", "Order tidak valid");
  try {
    const order = confirmManualPayment(parsed.data.orderId, user.id);
    const ticketCount = ticketsForOrder(order.id).length;
    return NextResponse.json({ order: { ...order, ticketCount } });
  } catch (err) {
    if (err instanceof CheckoutError) return apiError(err.status, "PAYMENT_CONFIRM_FAILED", err.message);
    return apiError(500, "SERVER_ERROR", "Konfirmasi pembayaran gagal");
  }
}
