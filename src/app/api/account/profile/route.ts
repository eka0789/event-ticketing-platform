import { NextResponse } from "next/server";
import { z } from "zod";
import { AccountError, updateAccountProfile } from "@/lib/account";
import { getDb } from "@/lib/db";
import { currentUser } from "@/lib/session";
import { apiError, crossOriginRejected, readJson } from "@/lib/http";

export const dynamic = "force-dynamic";

const PatchSchema = z.object({
  name: z.string().min(2).max(120),
});

export async function GET() {
  const user = await currentUser();
  if (!user) return apiError(401, "UNAUTHENTICATED", "Silakan masuk terlebih dahulu");
  return NextResponse.json({ user }, { headers: { "Cache-Control": "no-store, private" } });
}

export async function PATCH(req: Request) {
  const cross = crossOriginRejected(req);
  if (cross) return cross;
  const user = await currentUser();
  if (!user) return apiError(401, "UNAUTHENTICATED", "Silakan masuk terlebih dahulu");
  const parsed = PatchSchema.safeParse(await readJson(req));
  if (!parsed.success) return apiError(422, "INVALID_INPUT", "Nama tidak valid");
  try {
    const updated = updateAccountProfile(getDb(), user.id, parsed.data);
    return NextResponse.json({ user: updated }, { headers: { "Cache-Control": "no-store, private" } });
  } catch (err) {
    if (err instanceof AccountError) return apiError(err.status, "PROFILE_UPDATE_FAILED", err.message);
    return apiError(500, "SERVER_ERROR", "Gagal memperbarui profil");
  }
}
