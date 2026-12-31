import { cookies } from "next/headers";
import { SESSION_COOKIE, userForSessionToken } from "./auth";
import type { SessionUser } from "./rbac";

/** Server-only helpers that bind the auth service to the Next.js request cookies. */
export async function currentSessionToken(): Promise<string | null> {
  const jar = await cookies();
  return jar.get(SESSION_COOKIE)?.value ?? null;
}

export async function currentUser(): Promise<SessionUser | null> {
  return userForSessionToken(await currentSessionToken());
}

export async function setSessionCookie(token: string, expiresAt: string) {
  const jar = await cookies();
  jar.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: new Date(expiresAt),
  });
}

export async function clearSessionCookie() {
  const jar = await cookies();
  jar.set(SESSION_COOKIE, "", { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 0 });
}
