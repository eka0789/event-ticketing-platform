import { NextResponse } from "next/server";
import { z } from "zod";
import { AdminError, updateOrganization } from "@/lib/admin";
import { getDb } from "@/lib/db";
import { isPlatformAdmin } from "@/lib/rbac";
import { currentUser } from "@/lib/session";
import { apiError, crossOriginRejected, readJson } from "@/lib/http";

const Schema = z.object({
  orgId: z.string().min(1).max(80),
  status: z.enum(["active", "suspended"]).optional(),
  feeBps: z.number().int().min(0).max(3000).optional(),
});

export async function PATCH(req: Request) {
  const cross = crossOriginRejected(req);
  if (cross) return cross;
  const user = await currentUser();
  if (!user) return apiError(401, "UNAUTHENTICATED", "Silakan masuk terlebih dahulu");
  const db = getDb();
  if (!isPlatformAdmin(db, user.id)) {
    return apiError(403, "FORBIDDEN", "Hanya admin platform yang dapat mengubah organisasi");
  }
  const parsed = Schema.safeParse(await readJson(req));
  if (!parsed.success) return apiError(422, "INVALID_INPUT", "Data organisasi tidak valid");
  try {
    const organization = updateOrganization(db, user.id, parsed.data);
    return NextResponse.json({ organization });
  } catch (err) {
    if (err instanceof AdminError) return apiError(err.status, "ORG_UPDATE_FAILED", err.message);
    return apiError(500, "SERVER_ERROR", "Gagal memperbarui organisasi");
  }
}
