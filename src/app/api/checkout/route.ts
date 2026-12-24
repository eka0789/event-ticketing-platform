import { NextResponse } from "next/server";
import { z } from "zod";
import { checkout, CheckoutError } from "@/lib/commerce";
import { ticketsForOrder } from "@/lib/tickets";
import { currentUser } from "@/lib/session";
import { apiError, crossOriginRejected, readJson } from "@/lib/http";

const Schema = z.object({
  name: z.string().max(120),
  email: z.string().max(200),
  couponCode: z.string().max(30).optional().nullable(),
  idempotencyKey: z.string().min(8).max(100),
  items: z.array(z.object({ kind: z.enum(["ticket", "product"]), refId: z.string().max(80), qty: z.number().int().min(1).max(10) })).min(1).max(20),
});

export async function POST(req: Request) {
  const cross = crossOriginRejected(req);
  if (cross) return cross;
  const user = await currentUser();
  if (!user) return apiError(401, "UNAUTHENTICATED", "Silakan masuk untuk checkout");
  const parsed = Schema.safeParse(await readJson(req));
  if (!parsed.success) return apiError(422, "INVALID_INPUT", "Format order tidak valid");
  try {
    const result = await checkout({
      userId: user.id, name: parsed.data.name, email: parsed.data.email, items: parsed.data.items,
      couponCode: parsed.data.couponCode ?? undefined, idempotencyKey: parsed.data.idempotencyKey,
    });
    return NextResponse.json(
      { order: { ...result.order, tickets: ticketsForOrder(result.order.id) }, payment: result.payment, instructions: result.payment?.instructions ?? null, reused: result.reused },
      { status: result.reused ? 200 : 201 },
    );
  } catch (err) {
    if (err instanceof CheckoutError) return apiError(err.status, "CHECKOUT_FAILED", err.message);
    return apiError(500, "SERVER_ERROR", "Checkout gagal diproses");
  }
}
