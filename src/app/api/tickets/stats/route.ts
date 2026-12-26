import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { canCheckinEvent } from "@/lib/rbac";
import { eventCheckinStats } from "@/lib/tickets";
import { currentUser } from "@/lib/session";
import { apiError } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const user = await currentUser();
  if (!user) return apiError(401, "UNAUTHENTICATED", "Silakan masuk terlebih dahulu");
  const eventId = new URL(req.url).searchParams.get("eventId")?.trim() ?? "";
  if (!eventId || eventId.length > 80) {
    return apiError(422, "INVALID_INPUT", "eventId wajib diisi");
  }
  const db = getDb();
  if (!canCheckinEvent(db, user.id, eventId)) {
    return apiError(403, "FORBIDDEN", "Anda tidak memiliki akses statistik check-in event ini");
  }
  return NextResponse.json(
    { stats: eventCheckinStats(eventId, db) },
    { headers: { "Cache-Control": "no-store, private" } },
  );
}
