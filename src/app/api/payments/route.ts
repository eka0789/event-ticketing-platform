import { NextResponse } from "next/server";
import { z } from "zod";
import { markPaid, CheckoutError } from "@/lib/store";
import { demoRouteUnavailable } from "@/lib/demo-guard";

/** Simulated payment confirmation endpoint.
 *  In production this is ONLY called by verified Midtrans/Xendit webhooks
 *  (signature checked in /api/webhooks/*), never trusted from the browser. */
export async function POST(req: Request) {
  const unavailable = demoRouteUnavailable();
  if (unavailable) return unavailable;
  const parsed = z.object({ orderId: z.string().min(3), providerRef: z.string().optional() }).safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Body tidak valid" }, { status: 422 });
  try {
    const order = await markPaid(parsed.data.orderId, parsed.data.providerRef ?? "MANUAL-DEMO");
    return NextResponse.json({ order });
  } catch (e) {
    if (e instanceof CheckoutError) return NextResponse.json({ error: e.message }, { status: 404 });
    return NextResponse.json({ error: e instanceof Error ? e.message : "Gagal" }, { status: 409 });
  }
}
