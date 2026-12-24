import { NextResponse } from "next/server";
import { processMidtransWebhook } from "@/lib/payments";

/** Midtrans server-to-server notification. Paid only after the SHA512 signature verifies
 *  against MIDTRANS_SERVER_KEY and amount/currency match the order. */
export async function POST(req: Request) {
  const raw = await req.text();
  let body: Record<string, unknown>;
  try {
    body = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Payload bukan JSON" }, { status: 400 });
  }
  const result = processMidtransWebhook(body);
  if (result.httpStatus !== 200) return NextResponse.json({ error: result.error }, { status: result.httpStatus });
  return NextResponse.json({ status: result.outcome, duplicate: result.duplicate ?? false, orderStatus: result.order?.status ?? null });
}
