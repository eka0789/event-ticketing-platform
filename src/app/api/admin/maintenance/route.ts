import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { runMaintenance } from "@/lib/payments";
import { audit, isPlatformAdmin } from "@/lib/rbac";
import { dispatchOutbox } from "@/lib/reporting";
import { currentUser } from "@/lib/session";
import { apiError, crossOriginRejected } from "@/lib/http";

export async function POST(req: Request) {
  const cross = crossOriginRejected(req);
  if (cross) return cross;
  const user = await currentUser();
  if (!user) return apiError(401, "UNAUTHENTICATED", "Silakan masuk terlebih dahulu");
  const db = getDb();
  if (!isPlatformAdmin(db, user.id)) {
    return apiError(403, "FORBIDDEN", "Hanya admin platform yang dapat menjalankan maintenance");
  }
  const maintenance = runMaintenance({ db });
  const dispatched = dispatchOutbox(db);
  audit(db, {
    actorUserId: user.id,
    actorRole: "platform_admin",
    action: "maintenance.manual_run",
    targetType: "platform",
    targetId: "platform",
    meta: { expiredOrders: maintenance.expiredOrders, dispatched },
  });
  return NextResponse.json({ ...maintenance, dispatched });
}
