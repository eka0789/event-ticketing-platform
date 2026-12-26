import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";

export const dynamic = "force-dynamic";

export function GET() {
  try {
    const row = getDb().get<{ ok: number }>("select 1 as ok");
    if (row?.ok !== 1) throw new Error("DB ping failed");
    return NextResponse.json(
      { status: "ok", service: "tiketku-pro", db: "ok", time: new Date().toISOString() },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    console.error("[health] sqlite check failed:", err instanceof Error ? err.message : "unknown");
    return NextResponse.json(
      { status: "error", service: "tiketku-pro", db: "error", time: new Date().toISOString() },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
