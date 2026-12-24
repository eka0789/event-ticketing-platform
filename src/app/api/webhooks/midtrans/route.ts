import { NextResponse } from "next/server";
import { verifyMidtrans } from "@/lib/core";
import { markPaid } from "@/lib/store";

/** Midtrans server-to-server notification. Order is marked paid ONLY after
 *  the SHA512 signature verifies against MIDTRANS_SERVER_KEY. */
export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  if (!body?.order_id || !body?.signature_key) return NextResponse.json({ error: "Bad payload" }, { status: 400 });
  const ok = verifyMidtrans(body, process.env.MIDTRANS_SERVER_KEY ?? "");
  if (!ok) return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  if (String(body.transaction_status) === "settlement" || String(body.transaction_status) === "capture") {
    await markPaid(String(body.order_id), String(body.transaction_id ?? "midtrans"));
  }
  return NextResponse.json({ status: "ok" });
}
