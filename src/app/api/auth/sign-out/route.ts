import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { SESSION_COOKIE, signOut } from "@/lib/auth";
import { clearSessionCookie } from "@/lib/session";
import { crossOriginRejected } from "@/lib/http";

export async function POST(req: Request) {
  const cross = crossOriginRejected(req);
  if (cross) return cross;
  const jar = await cookies();
  signOut(jar.get(SESSION_COOKIE)?.value);
  await clearSessionCookie();
  return NextResponse.json({ ok: true });
}
