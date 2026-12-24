import { NextResponse } from "next/server";
import { z } from "zod";
import { RefundError, reviewRefund } from "@/lib/refunds";
import { currentUser } from "@/lib/session";
import { getDb } from "@/lib/db";
import { isPlatformAdmin } from "@/lib/rbac";
import { apiError, crossOriginRejected, readJson } from "@/lib/http";

const Schema = z.object({
  refundId: z.string().min(3).max(60),
  action: z.enum(["approve", "reject", "execute", "mark_succeeded"]),
  providerRef: z.string().max(120).optional(),
});

/** Platform-admin refund workflow: approve/reject, execute manual refund, or record a provider refund. */
export async function POST(req: Request) {
  const cross = crossOriginRejected(req);
  if (cross) return cross;
  const user = await currentUser();
  if (!user) return apiError(401, "UNAUTHENTICATED", "Silakan masuk terlebih dahulu");
  if (!isPlatformAdmin(getDb(), user.id)) return apiError(403, "FORBIDDEN", "Hanya admin platform yang dapat memproses refund");
  const parsed = Schema.safeParse(await readJson(req));
  if (!parsed.success) return apiError(422, "INVALID_INPUT", "Aksi refund tidak valid");
  try {
    const refund = reviewRefund({ refundId: parsed.data.refundId, adminUserId: user.id, action: parsed.data.action, providerRef: parsed.data.providerRef });
    return NextResponse.json({ refund });
  } catch (err) {
    if (err instanceof RefundError) return apiError(err.status, "REFUND_FAILED", err.message);
    return apiError(500, "SERVER_ERROR", "Refund gagal diproses");
  }
}
