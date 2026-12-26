import { NextResponse } from "next/server";
import { z } from "zod";
import { OrgError, removeStaff, upsertStaff } from "@/lib/orgs";
import { currentUser } from "@/lib/session";
import { apiError, crossOriginRejected, readJson } from "@/lib/http";

const Schema = z.object({ orgId: z.string().min(1).max(80), email: z.string().max(200), permissions: z.array(z.string()).max(20) });
const DeleteSchema = z.object({ orgId: z.string().min(1).max(80), userId: z.string().min(1).max(80) });

/** Owner/admin adds an existing account as staff with an explicit permission set. */
export async function POST(req: Request) {
  const cross = crossOriginRejected(req);
  if (cross) return cross;
  const user = await currentUser();
  if (!user) return apiError(401, "UNAUTHENTICATED", "Silakan masuk terlebih dahulu");
  const parsed = Schema.safeParse(await readJson(req));
  if (!parsed.success) return apiError(422, "INVALID_INPUT", "Data staff tidak valid");
  try {
    const member = upsertStaff({ orgId: parsed.data.orgId, actorUserId: user.id, email: parsed.data.email, permissions: parsed.data.permissions });
    return NextResponse.json({ member }, { status: 201 });
  } catch (err) {
    if (err instanceof OrgError) return apiError(err.status, "TEAM_FAILED", err.message);
    return apiError(500, "SERVER_ERROR", "Gagal menyimpan staff");
  }
}

/** Owner/admin removes a staff member from the organization (and their event assignments). */
export async function DELETE(req: Request) {
  const cross = crossOriginRejected(req);
  if (cross) return cross;
  const user = await currentUser();
  if (!user) return apiError(401, "UNAUTHENTICATED", "Silakan masuk terlebih dahulu");
  const parsed = DeleteSchema.safeParse(await readJson(req));
  if (!parsed.success) return apiError(422, "INVALID_INPUT", "Data staff tidak valid");
  try {
    removeStaff({ orgId: parsed.data.orgId, actorUserId: user.id, userId: parsed.data.userId });
    return NextResponse.json({ removed: true });
  } catch (err) {
    if (err instanceof OrgError) return apiError(err.status, "TEAM_FAILED", err.message);
    return apiError(500, "SERVER_ERROR", "Gagal menghapus staff");
  }
}
