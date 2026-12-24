import { NextResponse } from "next/server";
import { processXenditWebhook } from "@/lib/payments";

/** Xendit invoice callback. Verified with the x-callback-token header (or x-signature HMAC). */
export async function POST(req: Request) {
  const raw = await req.text();
  const result = processXenditWebhook(raw, {
    callbackToken: req.headers.get("x-callback-token"),
    signature: req.headers.get("x-signature"),
  });
  if (result.httpStatus !== 200) return NextResponse.json({ error: result.error }, { status: result.httpStatus });
  return NextResponse.json({ status: result.outcome, duplicate: result.duplicate ?? false, orderStatus: result.order?.status ?? null });
}
