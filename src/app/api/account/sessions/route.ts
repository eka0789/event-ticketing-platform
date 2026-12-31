import { NextResponse } from "next/server";
import { listAccountSessions, revokeOtherAccountSessions } from "@/lib/account";
import { getDb } from "@/lib/db";
import { currentSessionToken, currentUser } from "@/lib/session";
import { apiError, crossOriginRejected } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = await currentUser();
  if (!user) return apiError(401, "UNAUTHENTICATED", "Silakan masuk terlebih dahulu");
  const token = await currentSessionToken();
  const sessions = listAccountSessions(getDb(), user.id, token);
  return NextResponse.json({ sessions }, { headers: { "Cache-Control": "no-store, private" } });
}

export async function DELETE(req: Request) {
  const cross = crossOriginRejected(req);
  if (cross) return cross;
  const user = await currentUser();
  if (!user) return apiError(401, "UNAUTHENTICATED", "Silakan masuk terlebih dahulu");
  const token = await currentSessionToken();
  const res = revokeOtherAccountSessions(getDb(), user.id, token);
  return NextResponse.json(res, { headers: { "Cache-Control": "no-store, private" } });
}
