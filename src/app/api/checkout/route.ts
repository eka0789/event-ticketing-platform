import { NextResponse } from "next/server";
import { z } from "zod";
import { createOrder, CheckoutError } from "@/lib/store";
import { manualAdapter } from "@/lib/core";
import { demoRouteUnavailable } from "@/lib/demo-guard";

const Schema = z.object({
  name: z.string().min(2), email: z.string().email(),
  couponCode: z.string().max(30).optional(),
  idempotencyKey: z.string().min(8).max(100),
  items: z.array(z.object({ kind: z.enum(["ticket", "product"]), refId: z.string(), name: z.string().optional(), price: z.number().optional(), qty: z.number().int().min(1).max(10) })).min(1).max(20),
});

export async function POST(req: Request) {
  const unavailable = demoRouteUnavailable();
  if (unavailable) return unavailable;
  const parsed = Schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Format order tidak valid" }, { status: 422 });
  try {
    const order = await createOrder({ ...parsed.data, items: parsed.data.items.map(i => ({ kind: i.kind, refId: i.refId, name: i.name ?? "", price: i.price ?? 0, qty: i.qty })) });
    if (!order.providerRef) {
      const p = await manualAdapter.createPayment({ orderId: order.id, amount: order.total });
      order.providerRef = p.providerRef;
    }
    return NextResponse.json({ order, instructions: "Pembayaran demo manual VA. Di produksi: redirect Snap Midtrans / invoice Xendit." });
  } catch (e) {
    if (e instanceof CheckoutError) return NextResponse.json({ error: e.message }, { status: 409 });
    return NextResponse.json({ error: e instanceof Error ? e.message : "Server error" }, { status: 500 });
  }
}
