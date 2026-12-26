import { NextResponse } from "next/server";
import { z } from "zod";
import { listRefunds, RefundError, requestRefund } from "@/lib/refunds";
import { currentUser } from "@/lib/session";
import { getDb } from "@/lib/db";
import { apiError, crossOriginRejected, readJson } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = await currentUser();
  if (!user) return apiError(401, "UNAUTHENTICATED", "Silakan masuk terlebih dahulu");
  return NextResponse.json({ refunds: listRefunds(getDb(), { userId: user.id }) }, { headers: { "Cache-Control": "no-store, private" } });
}

const Schema = z.object({ orderId: z.string().min(3).max(60), reason: z.string().max(500).optional() });

/** Customer requests a full refund for their own eligible order. */
export async function POST(req: Request) {
  const cross = crossOriginRejected(req);
  if (cross) return cross;
  const user = await currentUser();
  if (!user) return apiError(401, "UNAUTHENTICATED", "Silakan masuk terlebih dahulu");
  const parsed = Schema.safeParse(await readJson(req));
  if (!parsed.success) return apiError(422, "INVALID_INPUT", "Data refund tidak valid");
  try {
    const refund = requestRefund({ orderId: parsed.data.orderId, userId: user.id, reason: parsed.data.reason });
    return NextResponse.json({ refund }, { status: 201 });
  } catch (err) {
    if (err instanceof RefundError) return apiError(err.status, err.status === 404 ? "NOT_FOUND" : "REFUND_NOT_ALLOWED", err.message);
    return apiError(500, "SERVER_ERROR", "Permintaan refund gagal");
  }
}
