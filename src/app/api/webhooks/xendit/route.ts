import { NextResponse } from "next/server";
import { processXenditWebhook } from "@/lib/payments";

const MAX_WEBHOOK_BYTES = 65_536;

/** Xendit invoice callback. Verified with the x-callback-token header (or x-signature HMAC). */
export async function POST(req: Request) {
  const raw = await req.text();
  if (raw.length > MAX_WEBHOOK_BYTES) {
    return NextResponse.json({ error: "Payload terlalu besar" }, { status: 413 });
  }
  const result = processXenditWebhook(raw, {
    callbackToken: req.headers.get("x-callback-token"),
    signature: req.headers.get("x-signature"),
  });
  if (result.httpStatus !== 200) return NextResponse.json({ error: result.error }, { status: result.httpStatus });
  return NextResponse.json({ status: result.outcome, duplicate: result.duplicate ?? false, orderStatus: result.order?.status ?? null });
}
