import { NextResponse } from "next/server";
import { processMidtransWebhook } from "@/lib/payments";

const MAX_WEBHOOK_BYTES = 65_536;

/** Midtrans server-to-server notification. Paid only after the SHA512 signature verifies
 *  against MIDTRANS_SERVER_KEY and amount/currency match the order. */
export async function POST(req: Request) {
  const raw = await req.text();
  if (raw.length > MAX_WEBHOOK_BYTES) {
    return NextResponse.json({ error: "Payload terlalu besar" }, { status: 413 });
  }
  let body: Record<string, unknown>;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return NextResponse.json({ error: "Payload tidak valid" }, { status: 400 });
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Payload bukan JSON" }, { status: 400 });
  }
  const result = processMidtransWebhook(body);
  if (result.httpStatus !== 200) return NextResponse.json({ error: result.error }, { status: result.httpStatus });
  return NextResponse.json({ status: result.outcome, duplicate: result.duplicate ?? false, orderStatus: result.order?.status ?? null });
}
