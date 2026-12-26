import { NextResponse } from "next/server";
import { expireStaleOrders, latestPayment, listOrdersForUser } from "@/lib/commerce";
import { ticketsForOrder } from "@/lib/tickets";
import { currentUser } from "@/lib/session";
import { getDb } from "@/lib/db";
import { apiError } from "@/lib/http";

export const dynamic = "force-dynamic";

/** Customer's own orders with their wallet tickets. Never returns other users' orders. */
export async function GET() {
  const user = await currentUser();
  if (!user) return apiError(401, "UNAUTHENTICATED", "Silakan masuk terlebih dahulu");
  const db = getDb();
  db.tx(() => expireStaleOrders(db));
  const orders = listOrdersForUser(user.id, db).map((o) => ({
    ...o,
    payment: latestPayment(db, o.id),
    tickets: ticketsForOrder(o.id, db),
  }));
  return NextResponse.json({ orders }, { headers: { "Cache-Control": "no-store, private" } });
}
