import { NextResponse } from "next/server";
import { z } from "zod";
import { assignEventStaff, OrgError, removeEventStaff } from "@/lib/orgs";
import { currentUser } from "@/lib/session";
import { apiError, crossOriginRejected, readJson } from "@/lib/http";

const AssignSchema = z.object({ eventId: z.string().min(1).max(80), email: z.string().email().max(200) });
const RemoveSchema = z.object({ eventId: z.string().min(1).max(80), userId: z.string().min(1).max(80) });

export async function POST(req: Request) {
  const cross = crossOriginRejected(req);
  if (cross) return cross;
  const user = await currentUser();
  if (!user) return apiError(401, "UNAUTHENTICATED", "Silakan masuk terlebih dahulu");
  const parsed = AssignSchema.safeParse(await readJson(req));
  if (!parsed.success) return apiError(422, "INVALID_INPUT", "Data penugasan staff event tidak valid");
  try {
    const assignment = assignEventStaff({ eventId: parsed.data.eventId, actorUserId: user.id, email: parsed.data.email });
    return NextResponse.json({ assignment }, { status: 201 });
  } catch (err) {
    if (err instanceof OrgError) return apiError(err.status, "EVENT_STAFF_FAILED", err.message);
    return apiError(500, "SERVER_ERROR", "Gagal menugaskan staff event");
  }
}

export async function DELETE(req: Request) {
  const cross = crossOriginRejected(req);
  if (cross) return cross;
  const user = await currentUser();
  if (!user) return apiError(401, "UNAUTHENTICATED", "Silakan masuk terlebih dahulu");
  const parsed = RemoveSchema.safeParse(await readJson(req));
  if (!parsed.success) return apiError(422, "INVALID_INPUT", "Data staff event tidak valid");
  try {
    removeEventStaff({ eventId: parsed.data.eventId, actorUserId: user.id, userId: parsed.data.userId });
    return NextResponse.json({ removed: true });
  } catch (err) {
    if (err instanceof OrgError) return apiError(err.status, "EVENT_STAFF_FAILED", err.message);
    return apiError(500, "SERVER_ERROR", "Gagal menghapus staff event");
  }
}
