import { NextResponse } from "next/server";
import { currentUser } from "@/lib/session";
import { getDb } from "@/lib/db";
import { checkinEventsFor, getMemberships, isPlatformAdmin } from "@/lib/rbac";
import { apiError } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = await currentUser();
  if (!user) return apiError(401, "UNAUTHENTICATED", "Silakan masuk terlebih dahulu");
  const db = getDb();
  const platformAdmin = isPlatformAdmin(db, user.id);
  return NextResponse.json({
    user: { ...user, role: platformAdmin ? "platform_admin" : "customer" },
    memberships: getMemberships(db, user.id),
    checkinEvents: checkinEventsFor(db, user.id),
  }, { headers: { "Cache-Control": "no-store, private" } });
}
